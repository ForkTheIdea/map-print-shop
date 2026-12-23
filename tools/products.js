import { shop } from '../src/design.js'
import { settings } from '../src/config.js'
import { inspectProduct } from '../src/providers.js'

const cfg = settings()
if (cfg.mode === 'demo')
  throw Error('To check SKUs, follow the sandbox guide first. Demo uses no provider accounts.')
for (const p of shop.products) {
  try {
    const result = await inspectProduct(cfg, p)
    console.log(p.sku, result)
    if (!result.match) process.exitCode = 1
  } catch {
    console.error(
      p.sku,
      'Product check failed. Confirm the SKU, key and environment in your Prodigi account.',
    )
    process.exitCode = 1
  }
}
