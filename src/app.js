import express from 'express'
import { fileURLToPath } from 'node:url'
import { catalog, draw, parseDesign, fonts, fontURL } from './design.js'
import { openShop } from './orders.js'

// A modest single-process limit. Add limits at the edge before accepting traffic.
function limit(maximum) {
  let minute,
    used = 0
  return (_req, res, next) => {
    const now = Math.floor(Date.now() / 60000)
    if (now !== minute) {
      minute = now
      used = 0
    }
    if (++used > maximum) return res.status(429).json({ error: 'Busy. Try again in a minute.' })
    next()
  }
}
export function application(cfg, deps) {
  const shop = openShop(cfg, deps)
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    })
    next()
  })
  app.get('/health', (_req, res) => res.json({ ok: true, mode: cfg.mode }))
  app.get('/api/catalog', (_req, res) => res.json(catalog(cfg.mode)))
  for (const family of Object.keys(fonts)) {
    app.get('/fonts/' + family + '.woff', (_req, res) =>
      res.sendFile(fileURLToPath(fontURL(fonts[family]))),
    )
  }
  function png(res, bytes) {
    if (!bytes) return res.sendStatus(404)
    res.type('png').send(Buffer.from(bytes))
  }
  if (cfg.mode === 'demo') {
    app.get('/api/demo/:id/print.png', (req, res) => png(res, shop.sample(req.params.id)?.png))
    app.get('/api/demo/:id/request.json', (req, res) => {
      const sample = shop.sample(req.params.id)
      if (!sample) return res.sendStatus(404)
      res.json(sample.payload)
    })
  } else {
    app.get('/api/art/:id/:expires/:sig.png', (req, res) => {
      const { id, expires, sig } = req.params
      png(res, shop.art(id, expires, sig))
    })
    // Stripe signs the exact bytes. This route must precede express.json.
    app.post(
      '/api/webhooks/stripe',
      express.raw({ type: 'application/json', limit: '256kb' }),
      async (req, res) => {
        let event
        try {
          event = shop.event(req.body, req.get('stripe-signature'))
        } catch {
          return res.sendStatus(400)
        }
        await shop.handle(event)
        res.sendStatus(200)
      },
    )
  }
  app.use(express.json({ limit: '2kb' }))
  function validate(req, res, next) {
    res.locals.design = parseDesign(req.body)
    if (!res.locals.design)
      return res.status(400).json({ error: 'Check the city, size, palette and caption.' })
    next()
  }
  app.post('/api/preview', limit(120), validate, (_req, res) =>
    png(res, draw(res.locals.design, true)),
  )
  app.post('/api/checkout', limit(10), validate, async (_req, res) =>
    res.json(await shop.checkout(res.locals.design)),
  )
  app.get('/api/orders/:id', (req, res) => {
    const order = shop.status(req.params.id)
    if (!order)
      return res
        .status(404)
        .json({ error: 'Order unavailable. Check the reference or contact the shop.' })
    res.json(order)
  })
  // Only the three browser files are public, regardless of where DATA_DIR points.
  for (const file of ['index.html', 'app.js', 'style.css']) {
    const path = fileURLToPath(new URL('../public/' + file, import.meta.url))
    app.get(file === 'index.html' ? ['/', '/index.html'] : '/' + file, (_req, res) =>
      res.sendFile(path),
    )
  }
  app.use((_req, res) => res.sendStatus(404))
  app.use((error, _req, res, _next) => {
    const status = [400, 413, 415].includes(error.status) ? error.status : 500
    if (status === 500)
      console.error('Shop operation failed. Check order status and provider dashboards.')
    res.status(status).json({ error: 'Unable to complete that request. Please try again.' })
  })
  return { app, shop }
}
