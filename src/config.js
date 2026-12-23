import { resolve, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { shop } from './design.js'

export function settings(env = process.env, forceDemo = false) {
  const mode = forceDemo ? 'demo' : env.SHOP_MODE || 'demo'
  if (!['demo', 'sandbox', 'live'].includes(mode))
    throw Error('Choose demo, sandbox or live for SHOP_MODE')
  const port = Number(env.PORT || 4173)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Check PORT')
  if (mode === 'demo') return { mode, host: '127.0.0.1', port, db: ':memory:' }

  const live = mode === 'live'
  if (
    live &&
    (env.ALLOW_LIVE !== 'I_ACCEPT_REAL_PAYMENTS' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shop.supportEmail))
  )
    throw Error('Live mode needs a public supportEmail in shop.json and explicit ALLOW_LIVE')
  const requireValue = (name, min = 16, prefix = '') => {
    const value = env[name]?.trim()
    if (!value || value.length < min || !value.startsWith(prefix))
      throw Error('Check ' + name + ' for ' + mode + ' mode')
    return value
  }
  const url = new URL(requireValue('PUBLIC_URL', 9, 'https://'))
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw Error('PUBLIC_URL must be an HTTPS origin')
  const db = resolve(env.DATA_DIR || 'state', mode + '.sqlite')
  const publicDir = fileURLToPath(new URL('../public/', import.meta.url))
  const fromPublic = relative(publicDir, db)
  if (!isAbsolute(fromPublic) && !fromPublic.startsWith('..' + sep))
    throw Error('DATA_DIR must be outside the public directory')
  return {
    mode,
    host: env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1',
    port,
    db,
    origin: url.origin,
    stripeKey: requireValue('STRIPE_SECRET_KEY', 16, live ? 'sk_live_' : 'sk_test_'),
    webhookSecret: requireValue('STRIPE_WEBHOOK_SECRET', 16, 'whsec_'),
    prodigiKey: requireValue('PRODIGI_API_KEY'),
    assetSecret: requireValue('ASSET_SECRET', 32),
    prodigiURL: live
      ? 'https://api.prodigi.com/v4.0/orders'
      : 'https://api.sandbox.prodigi.com/v4.0/orders',
  }
}
