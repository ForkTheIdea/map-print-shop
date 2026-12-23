# Build a fourth product

Imagine a neighborhood newsletter asked for a smaller print. Try a 6 × 8 inch version that someone could put on a desk. Use **demo mode** for this exercise. The example has a deliberately fictional SKU. Leave it out of connected checkouts.

## 1. Give the server a new choice

Open [shop.json](../shop.json) and find the `products` array. Insert the following object after its opening square bracket, with a comma separating it from the next object. Put it last instead if you want to keep the 8 × 10 as the first choice.

```json
{
  "id": "desk",
  "name": "Desk print · 6 × 8 in",
  "width": 6,
  "height": 8,
  "price": 1800,
  "shipping": 400,
  "glow": false,
  "sku": "DEMO-DESK-6X8",
  "attributes": {}
}
```

Restart `npm run demo`. Look for the new option. If it is missing, check for an extra or missing comma, then reload the page. Open [the catalog response](http://127.0.0.1:4173/api/catalog). It contains the display name and price but leaves out the printer settings.

## 2. Trace your choice

Choose **Paris**, **Desk print** and **Dusk**. Add *The long way home*. The total should be $22. In your browser's developer tools, open Network, change the caption and inspect the request to `/api/preview`. This is all the browser needs to send.

```json
{
  "city": "paris",
  "product": "desk",
  "theme": "dusk",
  "caption": "The long way home"
}
```

In [parseDesign](../src/design.js), follow the `product` ID back to the catalog. That lookup is why the server can choose a price and paper without trusting the browser to supply them. In the same file, `draw` scales the drawing to the selected aspect ratio.

## 3. Inspect the handoff

Simulate the order. Download the PNG and sample JSON. Your screen preview was 600 × 800. The new print should be **1800 × 2400**. The printer request should have `DEMO-DESK-6X8` and a single copy. Compare it with [printPayload](../src/providers.js). Changing the paper code here has no effect on the size of the saved PNG. The dimensions and SKU have to describe the same physical product.

## 4. Write a check that protects the result

Add this test to the bottom of [test/shop.test.js](../test/shop.test.js). Its imports and helper functions are already there.

```js
test('desk print costs $22 delivered and is 1800 by 2400 pixels', () => {
  const design = parseDesign({ ...small, product: 'desk' })
  assert.equal(design.product.price + design.product.shipping, 2200)
  assert.deepEqual(dimensions(draw(design)), [1800, 2400])
})
```

Run `npm test`. Try changing the shipping price to `500` and run the tests again. A failure tells you the delivered price changed. Restore `400` and verify it passes. You have just connected one change to the storefront, print renderer, order and automated tests.

Remove the practice product and its test when you're done, or replace the fictional SKU and attributes with a verified variant before following [the connection walkthrough](connect.md).
