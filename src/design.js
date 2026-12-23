import { readFileSync, readdirSync } from 'node:fs'
import { createCanvas, Path2D } from '@napi-rs/canvas'
import opentype from 'opentype.js'

export const shop = JSON.parse(readFileSync(new URL('../shop.json', import.meta.url)))
const folder = new URL('../maps/', import.meta.url)
const cities = new Map()
for (const file of readdirSync(folder)
  .filter((s) => s.endsWith('.json'))
  .sort()) {
  const d = JSON.parse(readFileSync(new URL(file, folder)))
  if (d.id + '.json' !== file || !d.tiles.length) throw Error('Invalid city file ' + file)
  cities.set(d.id, d)
}
if (!cities.size || !shop.featured.every((id) => cities.has(id)))
  throw Error('Check featured city IDs')
if (!shop.products.length || new Set(shop.products.map((p) => p.id)).size !== shop.products.length)
  throw Error('Provide unique products')
for (const p of shop.products) {
  if (
    !/^[a-z0-9-]+$/.test(p.id) ||
    !/^[\w-]+$/.test(p.sku) ||
    !p.attributes ||
    ![p.width, p.height, p.price, p.shipping].every(Number.isSafeInteger) ||
    p.price < 50 ||
    p.shipping < 0 ||
    p.width < 6 ||
    p.height < p.width ||
    p.height > 18 ||
    p.width > 16
  )
    throw Error('Check product ' + p.id)
}
const palettes = {
  atlantic: ['Atlantic', '#f7f5eb', '#88bbc6', '#ccdfce', '#183c4c'],
  terra: ['Terra', '#fff4e7', '#d7c4b1', '#f1d6c4', '#843928'],
  pine: ['Pine', '#f3f1df', '#b6d1c2', '#d7e1b5', '#1e493a'],
  dusk: ['Dusk', '#15272f', '#325364', '#284139', '#f9dca3'],
}
export function catalog(mode) {
  const keys = new Set([...shop.featured, ...cities.keys()])
  return {
    mode,
    name: shop.name,
    supportEmail: shop.supportEmail,
    cities: Array.from(keys, (key) => {
      const { id, name, country } = cities.get(key)
      return { id, name, country }
    }),
    themes: Object.entries(palettes).map(([id, v]) => ({ id, name: v[0], swatch: v[4] })),
    products: shop.products.map(({ sku, attributes, ...rest }) => rest),
  }
}
export function parseDesign(body) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !['theme', 'product', 'city', 'caption'].includes(k))
  )
    return null
  const city = cities.get(body.city)
  const product = shop.products.find((p) => p.id === body.product)
  const caption = typeof body.caption === 'string' ? body.caption.trim().normalize('NFC') : ''
  if (
    !city ||
    !product ||
    typeof body.theme !== 'string' ||
    !Object.hasOwn(palettes, body.theme) ||
    (body.caption !== undefined && typeof body.caption !== 'string') ||
    !/^[a-zA-Z0-9À-ÖØ-öø-ÿ .,!?'’&-]{0,36}$/.test(caption)
  )
    return null
  return { city, product, caption, theme: body.theme }
}

export const fonts = { serif: 'libre-baskerville', sans: 'dm-sans' }
export function fontURL(family) {
  return new URL(
    '../node_modules/@fontsource/' + family + '/files/' + family + '-latin-400-normal.woff',
    import.meta.url,
  )
}
function typeface(family) {
  const b = readFileSync(fontURL(family))
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))
}
const title = typeface(fonts.serif),
  plain = typeface(fonts.sans)
const geometry = new WeakMap()
function path(layer) {
  if (geometry.has(layer)) return geometry.get(layer)
  const p = new Path2D()
  for (const feature of layer)
    for (const shape of feature) {
      if (shape.length < 4) continue
      p.moveTo(shape[0], shape[1])
      for (let i = 2; i < shape.length; i += 2) p.lineTo(shape[i], shape[i + 1])
    }
  geometry.set(layer, p)
  return p
}

// Use one coordinate system for both the thumbnail and the frozen print.
export function draw({ city, product, theme, caption }, preview = false) {
  const width = preview ? 600 : product.width * 300
  const height = Math.round((width * product.height) / product.width)
  const page = createCanvas(width, height),
    ctx = page.getContext('2d')
  const [, bg, water, park, ink] = product.glow
    ? ['Glow', '#ffffff', '#d4d4d4', '#ededed', '#101010']
    : palettes[theme]
  const h = (1000 * height) / width
  ctx.scale(width / 1000, width / 1000)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 1000, h)
  const field = h - 337,
    unit = Math.max(900 / 4096, field / (4096 * 1.1))
  ctx.save()
  ctx.beginPath()
  ctx.rect(50, 50, 900, field)
  ctx.clip()
  ctx.translate(500 - 2048 * unit, 50 + field / 2 - 2252.8 * unit)
  ctx.scale(unit, unit)
  for (const tile of city.tiles) {
    ctx.save()
    ctx.translate(tile.x, tile.y)
    ctx.beginPath()
    ctx.rect(0, 0, 4096.2, 4096.2)
    ctx.clip()
    const m = tile.marks
    ctx.fillStyle = park
    ctx.fill(path(m.green))
    ctx.fillStyle = water
    ctx.fill(path(m.water))
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    for (const [key, w] of [
      ['stream', 2.2],
      ['street', 0.86],
      ['road', 1.85],
      ['highway', 3.8],
    ]) {
      ctx.lineWidth = w / unit
      ctx.strokeStyle = key === 'stream' ? water : ink
      ctx.stroke(path(m[key]))
    }
    ctx.restore()
  }
  ctx.restore()
  function line(font, str, y, size, max = 910) {
    const scale = Math.min(size, max / font.getAdvanceWidth(str, 1))
    const left = (1000 - font.getAdvanceWidth(str, scale)) / 2
    ctx.fillStyle = ink
    ctx.fill(new Path2D(font.getPath(str, left, y, scale).toPathData(3)))
  }
  const gps = (v, a, b) => Math.abs(v).toFixed(4) + '° ' + (v < 0 ? a : b)
  line(title, city.name.toUpperCase(), h - 177, 77)
  line(plain, caption || city.country.toUpperCase(), h - 119, 32)
  line(plain, gps(city.lat, 'S', 'N') + '   /   ' + gps(city.lon, 'W', 'E'), h - 74, 19)
  line(
    plain,
    'OpenFreeMap  ·  © OpenMapTiles  ·  © OpenStreetMap contributors  ·  openstreetmap.org/copyright',
    h - 24,
    14,
    935,
  )
  return page.toBuffer('image/png')
}
