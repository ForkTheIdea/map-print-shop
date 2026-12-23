// Import a small, fixed print area. No customer information goes to the tile host.
// Run once per city, not per customer. See maps/README.md for the data license.
import { writeFile } from 'node:fs/promises'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { gunzipSync } from 'node:zlib'

const [id, name, country, latArg, lonArg, level = '12'] = process.argv.slice(2)
const lat = Number(latArg),
  lon = Number(lonArg),
  z = Number(level)
if (
  !/^[a-z][a-z0-9-]{1,35}$/.test(id || '') ||
  !name ||
  !country ||
  !(Math.abs(lat) < 85 && Math.abs(lon) < 179.5 && Number.isInteger(z) && z >= 10 && z <= 14)
) {
  throw Error('Use npm run city -- london London England 51.5074 -0.1278 12')
}
const base = 'https://tiles.openfreemap.org/planet'
async function read(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error('Tile provider returned HTTP ' + response.status)
  return Buffer.from(await response.arrayBuffer())
}
const meta = JSON.parse(await read(base))
const template = meta.tiles[0]
if (new URL(template).origin !== new URL(base).origin) throw Error('Unexpected tile host')
const n = 2 ** z
const x0 = ((lon + 180) / 360) * n - 0.5
const y0 = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - 0.55
const tiles = []
const roads = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'minor',
  'street',
  'residential',
  'service',
  'unclassified',
])
for (let x = Math.floor(x0); x < x0 + 1; x++)
  for (let y = Math.floor(y0); y < y0 + 1.1; y++) {
    const url = template.replace('{z}', z).replace('{x}', x).replace('{y}', y)
    let bytes = await read(url)
    if (bytes[0] === 31 && bytes[1] === 139) bytes = gunzipSync(bytes)
    const { layers } = new VectorTile(new Pbf(bytes))
    const marks = { green: [], water: [], stream: [], street: [], road: [], highway: [] }
    for (const source of ['landcover', 'landuse', 'water', 'waterway', 'transportation']) {
      const layer = layers[source]
      if (!layer) continue
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i)
        const group = feature.properties.class
        let kind
        if (source === 'transportation' && feature.type === 2 && roads.has(group)) {
          if (feature.properties.brunnel === 'tunnel') continue
          kind = ['motorway', 'trunk', 'primary'].includes(group)
            ? 'highway'
            : ['secondary', 'tertiary'].includes(group)
              ? 'road'
              : 'street'
        } else if (source === 'water' && feature.type === 3) kind = 'water'
        else if (source === 'waterway' && feature.type === 2 && ['river', 'canal'].includes(group))
          kind = 'stream'
        else if (
          feature.type === 3 &&
          ['park', 'wood', 'grass', 'forest', 'recreation_ground', 'cemetery', 'garden'].includes(
            group,
          )
        )
          kind = 'green'
        if (!kind) continue
        // Preserve holes within a single polygon. Snap all geometry to a common tile grid.
        const paths = feature
          .loadGeometry()
          .map((pts) =>
            pts.flatMap((p) => [
              Math.round((p.x * 4096) / feature.extent),
              Math.round((p.y * 4096) / feature.extent),
            ]),
          )
        marks[kind].push(paths)
      }
    }
    tiles.push({ x: Math.round((x - x0) * 4096), y: Math.round((y - y0) * 4096), marks })
  }
if (!tiles.some((t) => t.marks.road.length + t.marks.street.length + t.marks.highway.length > 0))
  throw Error('No roads found here')
const data = {
  id,
  name,
  country,
  lat,
  lon,
  z,
  source: template,
  license: 'ODbL 1.0 · © OpenStreetMap contributors · OpenMapTiles · OpenFreeMap',
  tiles,
}
await writeFile(new URL('../maps/' + id + '.json', import.meta.url), JSON.stringify(data) + '\n', {
  flag: 'wx',
})
console.log('Saved ' + id + ' with ' + tiles.length + ' tile sections. Restart the server.')
