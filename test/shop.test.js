import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Stripe from 'stripe'
import { application } from '../src/app.js'
import { settings } from '../src/config.js'
import { parseDesign, draw } from '../src/design.js'
import { openShop } from '../src/orders.js'

const small = { city: 'panama-city', product: 'small', theme: 'atlantic', caption: 'The old café' }
const env = {
  SHOP_MODE: 'sandbox',
  PUBLIC_URL: 'https://shop.example.com',
  STRIPE_SECRET_KEY: 'sk_test_' + 'x'.repeat(30),
  STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(30),
  ASSET_SECRET: 'a'.repeat(40),
  PRODIGI_API_KEY: 'b'.repeat(32),
}
const headers = { 'Content-Type': 'application/json' }
function dimensions(bytes) {
  const png = Buffer.from(bytes)
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  return [png.readUInt32BE(16), png.readUInt32BE(20)]
}
async function listen(t, cfg, deps) {
  const { app, shop } = application(cfg, deps)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    shop.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  return {
    shop,
    get: (path) => fetch(base + path),
    post: (path, data, extra = {}) =>
      fetch(base + path, {
        method: 'POST',
        headers: { ...headers, ...extra },
        body: JSON.stringify(data),
      }),
  }
}

// No provider calls. Use Stripe's real signature verifier with a made-up signing key.
function fixture(live = false) {
  const cfg = {
    ...settings(env),
    db: join(mkdtempSync(join(tmpdir(), 'shop-test-')), 'orders.sqlite'),
  }
  if (live) cfg.mode = 'live' // Simulate manual review with fake clients only.
  const webhooks = new Stripe(env.STRIPE_SECRET_KEY).webhooks
  const f = { cfg, requests: [], response: 200 }
  const sessions = {
    async create(params, opts) {
      const id = params.client_reference_id
      assert.equal(opts.idempotencyKey, id)
      assert.equal(params.success_url, cfg.origin + '/?order=' + id)
      assert.equal(params.line_items[0].price_data.unit_amount, 3200)
      assert.equal(params.shipping_options[0].shipping_rate_data.fixed_amount.amount, 800)
      f.payment = {
        id: 'cs_' + id,
        metadata: params.metadata,
        client_reference_id: id,
        mode: 'payment',
        status: 'complete',
        payment_status: 'paid',
        amount_subtotal: 3200,
        amount_total: 4000,
        currency: 'usd',
        livemode: live,
        payment_intent: {
          status: 'succeeded',
          amount_received: 4000,
          latest_charge: { paid: true, amount_refunded: 0, disputed: false },
        },
        customer_details: { email: 'test@example.com' },
        collected_information: {
          shipping_details: {
            name: 'Test Buyer',
            address: {
              line1: '1 Example',
              city: 'Test City',
              state: 'NY',
              postal_code: '10001',
              country: 'US',
            },
          },
        },
      }
      f.event = {
        type: 'checkout.session.completed',
        livemode: live,
        data: { object: { id: f.payment.id, metadata: params.metadata } },
      }
      return { url: 'https://checkout.stripe.com/example', id: f.payment.id }
    },
    async retrieve(id, opts) {
      assert.equal(f.payment.id, id)
      assert.deepEqual(opts.expand, ['payment_intent.latest_charge'])
      return structuredClone(f.payment)
    },
  }
  f.signature = () => ({
    'stripe-signature': webhooks.generateTestHeaderString({
      payload: JSON.stringify(f.event),
      secret: env.STRIPE_WEBHOOK_SECRET,
    }),
  })
  f.deps = {
    stripe: { webhooks, checkout: { sessions } },
    async send(url, opts) {
      assert.equal(url, 'https://api.sandbox.prodigi.com/v4.0/orders')
      assert.equal(opts.headers['X-API-Key'], env.PRODIGI_API_KEY)
      const body = JSON.parse(opts.body)
      f.requests.push(body)
      return Response.json(
        {
          outcome: f.outcome || 'Created',
          order: { id: 'ord_1', merchantReference: body.merchantReference },
        },
        { status: f.response },
      )
    },
  }
  return f
}

test('Demo ignores keys and live settings. Incorrect modes stop at startup', () => {
  assert.equal(settings({ ...env, SHOP_MODE: 'live' }, true).mode, 'demo')
  assert.throws(() => settings({ ...env, SHOP_MODE: 'live' }))
  assert.throws(() => settings({ ...env, STRIPE_SECRET_KEY: 'sk_live_' + 'a'.repeat(30) }))
  assert.throws(() => settings({ ...env, PUBLIC_URL: 'http://shop.example.com' }))
  assert.throws(() => settings({ ...env, ASSET_SECRET: 'short' }))
  assert.throws(() => settings({ ...env, DATA_DIR: './public/database' }), /DATA_DIR/)
})
test('The three sample cities render. Glow ignores palette and rejects unknown input', () => {
  for (const city of ['new-york', 'paris', 'panama-city']) {
    const d = parseDesign({ ...small, city, product: 'glow' })
    assert.deepEqual(dimensions(draw(d, true)), [600, 800])
    assert.deepEqual(draw(d, true), draw({ ...d, theme: 'pine' }, true))
  }
  for (const change of [
    { theme: 'constructor' },
    { product: 'x' },
    { caption: '🦊' },
    { caption: 'x'.repeat(37) },
    { price: 1 },
  ]) {
    assert.equal(parseDesign({ ...small, ...change }), null)
  }
})
test('Local demo works through HTTP and returns real artwork plus a fictional printer request', async (t) => {
  const { get, post } = await listen(t, settings({}))
  assert.equal((await get('/')).status, 200)
  assert.equal((await get('/fonts/serif.woff')).status, 200)
  assert.equal((await get('/.env')).status, 404)
  assert.equal((await get('/src/config.js')).status, 404)
  assert.equal((await post('/api/webhooks/stripe', {})).status, 404)
  assert.equal((await post('/api/checkout', { ...small, price: 1 })).status, 400)
  const preview = await post('/api/preview', small)
  assert.deepEqual(dimensions(await preview.arrayBuffer()), [600, 750])
  const { url } = await (await post('/api/checkout', small)).json()
  const id = new URL(url, 'https://example.com').searchParams.get('order')
  const result = await (await get('/api/orders/' + id)).json()
  assert.equal(result.status, 'submitted')
  assert.equal(result.total, 4000)
  const png = await get('/api/demo/' + id + '/print.png')
  assert.deepEqual(dimensions(await png.arrayBuffer()), [2400, 3000])
  const body = await (await get('/api/demo/' + id + '/request.json')).json()
  assert.equal(body.recipient.email, 'example@example.com')
  assert.equal(body.items[0].sku, 'GLOBAL-FAP-8X10')
})
test('Signed sandbox callback, repeat delivery, restricted artwork and private receipt', async (t) => {
  const f = fixture()
  const { post, get } = await listen(t, f.cfg, f.deps)
  assert.equal((await post('/api/checkout', small)).status, 200)
  const id = f.payment.client_reference_id
  const path = '/api/webhooks/stripe'
  assert.equal((await post(path, f.event)).status, 400)
  assert.equal((await get('/api/demo/' + id + '/print.png')).status, 404)
  assert.equal((await (await get('/api/orders/' + id)).json()).status, 'pending')
  assert.equal(f.requests.length, 0)
  for (let i = 0; i < 2; i++) assert.equal((await post(path, f.event, f.signature())).status, 200)
  assert.equal(f.requests.length, 1)
  const request = f.requests[0],
    item = request.items[0]
  assert.equal(request.idempotencyKey, id)
  assert.equal(request.recipient.address.postalOrZipCode, '10001')
  assert.equal(item.sku, 'GLOBAL-FAP-8X10')
  assert.equal(item.sizing, 'fitPrintArea')
  const asset = new URL(item.assets[0].url)
  assert.equal(asset.origin, f.cfg.origin)
  assert.equal((await get(asset.pathname.replace('.png', '0.png'))).status, 404)
  assert.deepEqual(dimensions(await (await get(asset.pathname)).arrayBuffer()), [2400, 3000])
  const info = await (await get('/api/orders/' + id)).json()
  assert.equal(info.status, 'submitted')
  assert.deepEqual(Object.keys(info).sort(), ['city', 'id', 'mode', 'product', 'status', 'total'])
})
test('Wrong session, unpaid, wrong amount, wrong mode, missing shipping and expiry never print', async (t) => {
  const f = fixture(),
    shop = openShop(f.cfg, f.deps)
  t.after(() => shop.close())
  await shop.checkout(parseDesign(small))
  const id = f.payment.client_reference_id,
    valid = structuredClone(f.payment)
  await shop.handle({ ...f.event, data: { object: { id: 'mismatch', metadata: { orderId: id } } } })
  await assert.rejects(shop.handle({ ...f.event, livemode: true }))
  f.payment.payment_status = 'unpaid'
  await shop.handle(f.event)
  for (const change of [
    { amount_total: 5 },
    { currency: 'eur' },
    { collected_information: null },
    { livemode: true },
  ]) {
    f.payment = { ...valid, ...change }
    await assert.rejects(shop.handle(f.event))
  }
  assert.equal(shop.status(id).status, 'pending')
  f.payment = { ...valid, status: 'expired', payment_status: 'unpaid' }
  await shop.handle({ ...f.event, type: 'checkout.session.expired' })
  assert.equal(shop.status(id).status, 'expired')
  assert.equal(f.requests.length, 0)
})
test('A timeout or issue is reviewable after restart and retry reuses the same key', async (t) => {
  const f = fixture(),
    first = openShop(f.cfg, f.deps)
  await first.checkout(parseDesign(small))
  f.response = 503
  await assert.rejects(first.handle(f.event))
  first.close()
  const shop = openShop(f.cfg, f.deps)
  t.after(() => shop.close())
  const id = f.payment.client_reference_id
  assert.equal(shop.status(id).status, 'paid')
  f.response = 200
  f.outcome = 'CreatedWithIssues'
  await assert.rejects(shop.release(id))
  f.outcome = 'AlreadyExists'
  await shop.release(id)
  assert.equal(shop.status(id).status, 'submitted')
  assert.deepEqual(f.requests[0], f.requests[2])
  await assert.rejects(shop.release(id))
})
test('Live payment waits for a manual release and is rechecked for refunds', async (t) => {
  const f = fixture(true),
    shop = openShop(f.cfg, f.deps)
  t.after(() => shop.close())
  await shop.checkout(parseDesign(small))
  const id = f.payment.client_reference_id
  await shop.handle(f.event)
  await shop.handle(f.event)
  assert.equal(shop.status(id).status, 'paid')
  assert.equal(f.requests.length, 0)
  const charge = f.payment.payment_intent.latest_charge
  charge.amount_refunded = 500
  await assert.rejects(shop.release(id))
  assert.equal(f.requests.length, 0)
  charge.amount_refunded = 0
  assert.equal(await shop.release(id), 'ord_1')
  assert.equal(shop.status(id).status, 'submitted')
})

test('Duplicate callbacks during a release submit a single print', async (t) => {
  const f = fixture()
  const shop = openShop(f.cfg, f.deps)
  t.after(() => shop.close())
  await shop.checkout(parseDesign(small))
  await Promise.all([shop.handle(f.event), shop.handle(f.event)])
  assert.equal(f.requests.length, 1)
})
test('Four days of downtime preserve a paid order. A missed callback can be reconciled', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const f = fixture(),
    shop = openShop(f.cfg, f.deps)
  t.after(() => shop.close())
  await shop.checkout(parseDesign(small))
  const id = f.payment.client_reference_id
  t.mock.timers.tick(4 * 86400000)
  shop.cleanup()
  assert.equal(shop.status(id).status, 'pending')
  await shop.reconcile(id)
  assert.equal(shop.status(id).status, 'submitted')
  const path = new URL(f.requests[0].items[0].assets[0].url).pathname.split('/')
  const read = () => shop.art(id, path[4], path[5].slice(0, -4))
  assert.ok(read())
  t.mock.timers.tick(15 * 86400000)
  assert.equal(read(), undefined)
  shop.cleanup()
})

test('Provider catalog check only reads products and flags a mismatched variant', async () => {
  const { inspectProduct } = await import('../src/providers.js')
  const { product } = parseDesign(small)
  const cfg = settings(env)
  const send = async (url, opts) => {
    assert.equal(url.href, 'https://api.sandbox.prodigi.com/v4.0/products/' + product.sku)
    assert.equal(opts.method, 'GET')
    return Response.json({
      product: {
        sku: product.sku,
        variants: [
          {
            shipsTo: ['US'],
            attributes: product.attributes,
            printAreaSizes: { default: { horizontalResolution: 2400, verticalResolution: 3000 } },
          },
        ],
      },
    })
  }
  assert.equal((await inspectProduct(cfg, product, send)).match, true)
  assert.equal((await inspectProduct(cfg, { ...product, attributes: {} }, send)).match, false)
})
