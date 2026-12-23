# City data and credits

These are simplified street and water drawings. A missing lane, new road or changed shoreline is possible. Check the neighborhood against a recent local source before you offer it. Use public city centers. The JSON records the exact center and zoom you select.

## Where it comes from

[OpenFreeMap](https://openfreemap.org/) serves [OpenMapTiles](https://openmaptiles.org/) vector tiles containing data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The extracted, rearranged map databases in this folder are provided under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). This applies to the map data. The source template is recorded in each JSON file.

[The importer](../tools/city.js) reads a small number of adjacent tiles for each city, keeps selected geometry for roads, waterways and green space, omits names, drops tunnels, classifies widths and converts points to a 4096-unit tile grid. Coordinates are flattened into alternating x and y values. Each tile stores its offset from the upper left of the drawing. Regenerating later may pull newer data.

Keep the [OpenFreeMap and OpenMapTiles credits](https://openfreemap.org/quick_start/) and [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) visible on the site and on printed work. The template includes a readable credit line and the copyright URL. Check against your proof, especially if trimming edges. Keep the map databases, source, changes and license available when redistributing or adapting them. Read the [OSMF attribution guidance](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) for your use.

The local font packages provide Libre Baskerville and DM Sans under the [SIL Open Font License](https://openfontlicense.org/). Their license files ship in the installed Fontsource packages.
