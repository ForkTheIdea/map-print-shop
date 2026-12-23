import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { draw } from './design.js'
import { providers, printPayload, verifyPayment } from './providers.js'

const day = 86_400_000
function sign(secret, id, until) {
  return createHmac('sha256', secret)
    .update(id + '/' + until)
    .digest('hex')
}
function forDemo(order) {
  return printPayload(
    order,
    {
      name: 'Sample Buyer',
      email: 'example@example.com',
      address: {
        line1: '123 Example Street',
        townOrCity: 'Sample City',
        stateOrCounty: 'NY',
        countryCode: 'US',
        postalOrZipCode: '10001',
      },
    },
    'https://example.invalid/signed-print.png',
  )
}

export function openShop(cfg, deps = {}) {
  const api = providers(cfg, deps)
  const demo = cfg.mode === 'demo'
  if (!demo) mkdirSync(dirname(cfg.db), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(cfg.db)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;')
  db.exec(
    'CREATE TABLE IF NOT EXISTS orders (' +
      'id TEXT PRIMARY KEY, created INTEGER, city TEXT, product TEXT, total INTEGER, ' +
      'status TEXT, session TEXT UNIQUE, paid INTEGER, printer TEXT, png BLOB, lease INTEGER DEFAULT 0)',
  )
  function get(id) {
    const row = db
      .prepare('SELECT id,city,product,total,status,session,paid,printer FROM orders WHERE id=?')
      .get(id)
    if (row) return { ...row, product: JSON.parse(row.product) }
  }
  function cleanup() {
    if (demo) {
      db.exec(
        'DELETE FROM orders WHERE rowid NOT IN (SELECT rowid FROM orders ORDER BY rowid DESC LIMIT 8)',
      )
      return
    }
    // Only Stripe can expire a checkout. Keep pending work through downtime.
    db.prepare(
      "UPDATE orders SET png=NULL WHERE status='submitted' AND paid<? AND png IS NOT NULL",
    ).run(Date.now() - 14 * day)
  }
  function readPNG(id) {
    return db.prepare('SELECT png FROM orders WHERE id=?').get(id)?.png
  }
  function art(id, expires, sig) {
    if (
      demo ||
      !/^[0-9a-f]{64}$/.test(sig) ||
      !/^\d{13}$/.test(expires) ||
      Date.now() >= Number(expires) ||
      !timingSafeEqual(Buffer.from(sign(cfg.assetSecret, id, expires)), Buffer.from(sig))
    )
      return
    const row = get(id)
    if (row?.paid && row.paid + 14 * day === Number(expires)) return readPNG(id)
  }

  async function checkout(design) {
    if (
      !demo &&
      db.prepare("SELECT count(*) AS n FROM orders WHERE status='pending'").get().n >= 50
    )
      throw Error('Reconcile pending checkouts before taking more orders')
    const { product, city } = design
    const id = randomUUID(),
      total = product.price + product.shipping
    // Freeze before redirect so a later change to map data or prices cannot change an order.
    const png = draw(design)
    db.prepare(
      'INSERT INTO orders (id,created,city,product,total,status,png) VALUES(?,?,?,?,?,?,?)',
    ).run(id, Date.now(), city.name, JSON.stringify(product), total, 'pending', png)
    cleanup()
    if (demo) {
      const sample = forDemo(get(id))
      db.prepare("UPDATE orders SET paid=?,status='submitted',printer=? WHERE id=?").run(
        Date.now(),
        'simulated-' + sample.merchantReference,
        id,
      )
      return { url: '/?order=' + id }
    }
    try {
      const session = await api.create(get(id))
      if (!session.id || !session.url) throw Error('Checkout unavailable')
      db.prepare('UPDATE orders SET session=? WHERE id=?').run(session.id, id)
      return { url: session.url }
    } catch (error) {
      db.prepare("UPDATE orders SET status='failed',png=NULL WHERE id=?").run(id)
      throw error
    }
  }

  // Only the CLI can release a live order. A retry always uses the same provider key.
  async function release(id) {
    const row = get(id)
    if (demo || !row?.paid || row.status !== 'paid')
      throw Error('Expected a paid order awaiting review')
    const until = row.paid + 14 * day
    if (until <= Date.now() + day || !readPNG(id)) throw Error('Print link lifetime is too short')
    // A short SQLite lease also covers a concurrent CLI process. After a crash
    // the next attempt uses the original idempotency key at the printer.
    const now = Date.now(),
      lease = now + 120000
    const claimed = db
      .prepare("UPDATE orders SET lease=? WHERE id=? AND status='paid' AND lease<=?")
      .run(lease, id, now)
    if (!claimed.changes) throw Error('Release is already in progress')
    try {
      const recipient = verifyPayment(row, await api.retrieve(row.session), cfg.mode)
      const url =
        cfg.origin +
        '/api/art/' +
        id +
        '/' +
        until +
        '/' +
        sign(cfg.assetSecret, id, until) +
        '.png'
      const printer = await api.print(printPayload(row, recipient, url))
      db.prepare("UPDATE orders SET status='submitted',printer=? WHERE id=? AND status='paid'").run(
        printer,
        id,
      )
      return printer
    } finally {
      db.prepare('UPDATE orders SET lease=0 WHERE id=? AND lease=?').run(id, lease)
    }
  }
  async function handle(event) {
    if (event.livemode !== (cfg.mode === 'live')) throw Error('Wrong Stripe environment')
    if (
      ![
        'checkout.session.completed',
        'checkout.session.async_payment_succeeded',
        'checkout.session.expired',
        'checkout.session.async_payment_failed',
      ].includes(event.type)
    )
      return
    const obj = event.data.object,
      id = obj.metadata?.orderId
    if (typeof id !== 'string') return
    const row = get(id)
    if (!row || obj.id !== row.session || row.printer || !['pending', 'paid'].includes(row.status))
      return
    await reconcile(id, event.type)
  }
  async function reconcile(id, eventType) {
    const row = get(id)
    if (demo || !row?.session || !['pending', 'paid'].includes(row.status))
      throw Error('No open order to reconcile')
    if (row.status === 'pending') {
      const current = await api.retrieve(row.session)
      if (
        current.status === 'expired' ||
        (eventType === 'checkout.session.async_payment_failed' &&
          current.payment_status === 'unpaid')
      ) {
        const status = current.status === 'expired' ? 'expired' : 'failed'
        db.prepare("UPDATE orders SET status=?,png=NULL WHERE id=? AND status='pending'").run(
          status,
          id,
        )
        return
      }
      if (current.payment_status !== 'paid') return
      verifyPayment(row, current, cfg.mode)
      db.prepare("UPDATE orders SET status='paid',paid=? WHERE id=? AND status='pending'").run(
        Date.now(),
        id,
      )
    }
    const pending = db.prepare("SELECT lease FROM orders WHERE id=? AND status='paid'").get(id)
    if (cfg.mode === 'sandbox' && pending && pending.lease <= Date.now()) await release(id)
  }
  return {
    checkout,
    release,
    reconcile,
    cleanup,
    art,
    event: api?.event,
    handle,
    status(id) {
      const row = get(id)
      if (row)
        return {
          id,
          mode: cfg.mode,
          status: row.status,
          total: row.total,
          city: row.city,
          product: row.product.name,
        }
    },
    sample(id) {
      const row = demo && get(id)
      if (row) return { payload: forDemo(row), png: readPNG(id) }
    },
    list: () =>
      db
        .prepare(
          "SELECT id,datetime(created/1000,'unixepoch') AS utc,status,total,printer FROM orders ORDER BY created DESC",
        )
        .all(),
    close: () => db.close(),
  }
}
