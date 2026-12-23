import { settings } from '../src/config.js'
import { openShop } from '../src/orders.js'

process.umask(0o077)
const config = settings()
if (config.mode === 'demo')
  throw Error('Demo orders are only available in the running browser session')
const shop = openShop(config)
try {
  if (process.argv[2] === 'reconcile') {
    const id = process.argv[3]
    await shop.reconcile(id)
    console.log('Order status: ' + shop.status(id).status)
  } else if (process.argv[2] === 'release') {
    const id = process.argv[3]
    if (!id || !shop.status(id)) throw Error('Choose an order from npm run orders')
    const reference = await shop.release(id)
    console.log('Print service accepted order ' + reference)
  } else console.table(shop.list())
} catch {
  console.error(
    'No confirmed release. Check the payment, print dashboard and order ID before retrying.',
  )
  process.exitCode = 1
} finally {
  shop.close()
}
