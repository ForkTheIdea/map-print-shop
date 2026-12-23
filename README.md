# Build a map print shop

We tried a map of Panama City on glow paper. The fun part was turning the lights off. The part worth sharing was everything between choosing a city and getting the right file to a printer.

Build that path here. **City Paper** is a sample shop you can rename. Choose a place, change the colors, write a line someone will recognize and open the exact artwork that would go to print.

<img src="docs/panama.png" alt="Panama City streets along the bay in the Atlantic palette" width="340">

## Make one print on your computer

Install [Node.js](https://nodejs.org/) 22.14 or later in the 22.x line, or Node 24. Download the ZIP, extract it, and open a terminal in the folder containing `package.json`. On Windows, use Command Prompt. Run these commands in order.

```sh
npm ci
npm run demo
```

Open [the local studio](http://127.0.0.1:4173). The first command downloads the libraries. The demo then runs on your computer without accounts or API calls. Node 22 may show an experimental SQLite warning.

1. Choose **Panama City**, **Fine art · 8 × 10 in** and **Atlantic**. Type a caption like *Our first apartment*.
2. Click **Simulate order**. The $40 example includes $8 shipping. The demo cannot charge a card or send an order.
3. Download **both files** from the receipt. Open the 2400 × 3000 PNG. In the JSON, find `items[0].sku` and `items[0].assets[0].url`. One tells the printer which paper and size to use. The other tells it where to collect the image. The demo uses a fictional address and an intentionally inactive URL.
4. Go back and try **Glow**. The design switches to grayscale. The physical paper supplies the glow. A screen preview cannot predict the result.
5. Press Ctrl+C in the terminal to stop. The last eight demo orders exist in memory only. Run `npm test` in the same folder to exercise the checkout and print handoff with simulated providers.

**Want us to make a map?** Send [@ForkTheIdea](https://x.com/ForkTheIdea) the city you have in mind. A city name is enough. Keep addresses and payment details out of public replies.

## Make the shop yours

**Change the shelf.** Open [shop.json](shop.json). Change `name`, edit the order of `featured` city IDs or remove a product. Prices and shipping are in US cents. Change `small.price` (the `price` field on the product with ID `small`) from `3200` to `3500` and restart. With $8 shipping you should now see $43. Try the exercise after running the original tests. If you keep a change, update the sample expectations in [test/shop.test.js](test/shop.test.js) too.

**Add a city.** Pick the center of a public place you know, in decimal latitude then longitude. This example adds central London.

```sh
npm run city -- london London England 51.5074 -0.1278 12
npm run demo
```

The importer needs internet and saves a new `maps/london.json`. Reload the page and select London. For a closer view, run it again with a new ID, such as `london-close`, and zoom 13. Zoom 10 covers more ground. Zoom 14 shows a much smaller area. Use quotes around names with spaces. The importer refuses to overwrite existing IDs. Check [map credits and coverage](maps/README.md) before sharing.

**Draw a different print.** In [src/design.js](src/design.js), find `palettes`. Each row holds a label followed by the paper, water, park and ink colors. Change one, restart, then compare the preview and download. For typography or margins, go to `draw` in the same file. The preview uses a 600-pixel width. The final raster uses 300 pixels per inch in each direction.

**Connect your own accounts.** Follow [the Stripe, Prodigi and hosting walkthrough](docs/connect.md). It covers the HTTPS endpoint, keys, a test transaction, checking the order and recovering a missed payment notification. The repo contains no hosted store or account configuration.

## Follow a single order through the code

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Shop server
    participant C as Stripe Checkout
    participant P as Prodigi
    B->>S: City, product, palette and caption
    S-->>B: Preview PNG
    B->>S: Confirm design
    S->>S: Save print PNG, price and product
    S->>C: Create payment session
    C-->>S: Checkout URL
    S-->>B: Open checkout
    B->>C: Pay and provide delivery details
    C->>S: Signed event
    S->>C: Check amount, payment and shipping
    C-->>S: Verified session
    Note over S: Live orders wait for manual release
    S->>P: SKU, recipient and signed image link
    P->>S: Fetch the frozen print PNG
    B->>S: Check status
    S-->>B: Payment or submission status
```

| What happens | Where to look |
| --- | --- |
| The browser sends a city ID, product ID, palette and caption. | [Form](public/index.html) · [browser logic](public/app.js) · [styles](public/style.css) |
| The server validates those four fields and looks up the price itself. | [HTTP routes](src/app.js) · [catalog and renderer](src/design.js) |
| Checkout saves the full PNG and product snapshot before redirecting. | [Order storage](src/orders.js) · [Stripe Checkout parameters](src/providers.js) |
| A signed notification prompts the server to retrieve the payment and verify its amount and status. | [Webhook route](src/app.js) · [payment checks](src/providers.js) |
| The printer receives a product code, shipping details and a temporary link to that frozen PNG. | [Print request](src/providers.js) · [release and image access](src/orders.js) |
| The customer sees payment or submission status. The operator handles exceptions. | [Receipt](public/app.js) · [operator commands](tools/orders.js) |

For a hands-on walkthrough, [build a fourth product](docs/build.md). You'll edit the catalog, render the new size, inspect the request, and write a test.

## What you can build on

The included shop sells one print at a time in USD and collects US delivery addresses. The fixed sample prices are for learning. Bring your own verified paper, shipping costs and sales policies. There is no automated tax calculation, refund processing, shipment tracking, customer login or cart. The three bundled city extracts and two fonts support local rendering. Captions support up to 36 characters in the Latin alphabet with selected accents and punctuation.

This project was tested locally with simulated payment and print services. Run the sandbox walkthrough on your own account before considering real sales. Keep the [map credits](maps/README.md) on every print.

*Fork the Idea · Take an idea. Make it yours.*
