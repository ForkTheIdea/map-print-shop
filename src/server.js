import { settings } from './config.js'
import { application } from './app.js'

process.umask(0o077)
const cfg = settings(process.env, process.argv.includes('--demo'))
const { app, shop } = application(cfg)
shop.cleanup()
setInterval(shop.cleanup, 3600000).unref()
app.listen(cfg.port, cfg.host, () => {
  console.log(
    'Shop mode: ' + cfg.mode + ' · ' + (cfg.origin || 'http://' + cfg.host + ':' + cfg.port),
  )
})
