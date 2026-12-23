import { settings } from '../src/config.js'
import { catalog } from '../src/design.js'

const cfg = settings()
const menu = catalog(cfg.mode)
console.log(
  menu.name +
    ' · ' +
    cfg.mode +
    ' · ' +
    menu.cities.length +
    ' cities · ' +
    menu.products.length +
    ' sizes and finishes',
)
console.log(cfg.mode === 'demo' ? 'No provider connections.' : 'Print endpoint: ' + cfg.prodigiURL)
console.log('Local settings checked. No credentials or product availability tested.')
