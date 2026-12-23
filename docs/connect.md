# Connect your own Stripe and Prodigi accounts

Start with [one local order](../README.md). Once you have a PNG and a sample JSON request, this guide replaces the simulated payment and printer with their test services.

| Mode | What happens |
| --- | --- |
| `npm run demo` | Loopback only. A local simulation with downloadable files. No provider calls or durable orders. |
| `SHOP_MODE=sandbox` and `npm start` | Stripe test Checkout. A verified paid order goes to the Prodigi sandbox automatically. |
| `SHOP_MODE=live` and `npm start` | Real payment with explicit opt-in. Every print requires a separate manual release. |

**Keep real keys, customer details and actual order files out of Git, screenshots and issue reports.** Use fictional information in the sandbox. A public tunnel or host makes your test service reachable by others. Share the source code separately from any running service.

## 1. Choose an HTTPS address

Stripe sends payment events to your server. Prodigi needs to download the print PNG. Both must be able to reach the same shop. A URL starting with `127.0.0.1` works only on your computer.

- **Temporary test** — Use an HTTPS tunnel you control, forwarding only to the local shop on port 4173. Reserve its address first. Keep the tunnel and server running until the printer has fetched the file. Close both after testing. If the URL changes, update Stripe and `PUBLIC_URL` before making another order.
- **Hosted test** — Use your own HTTPS service with persistent storage. See the [Render example below](#optional-render-setup). Get the assigned hostname first. A static site cannot run this server.

Use the full HTTPS origin, with no credentials, subdirectory, query string or fragment. We use `https://shop.example.com` below as a placeholder.

## 2. Wire up Stripe in its test environment

1. Open your own [Stripe sandbox or test environment](https://docs.stripe.com/testing). Get the server secret key starting with `sk_test_`. You do not need a publishable key because the [Checkout Session](https://docs.stripe.com/api/checkout/sessions/create) sends the browser to Stripe's payment page.
2. In Stripe's [webhook settings](https://docs.stripe.com/webhooks), add an event destination for your account. Choose a webhook endpoint and enter `https://shop.example.com/api/webhooks/stripe` using your real test hostname. Select these snapshot events.

   - `checkout.session.completed`
   - `checkout.session.expired`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`

3. Save the endpoint and put **its** signing secret starting with `whsec_` in your server settings. A different endpoint or a local CLI listener has a different signing secret. Keep the [raw request body intact](https://docs.stripe.com/webhooks/signature). The webhook route is deliberately registered before the JSON parser.

The receipt page only reads order status. A signed event triggers a fresh Checkout Session lookup. The code checks the stored reference and amount, payment status, charge, refunds and shipping address. This follows [Stripe's fulfillment flow](https://docs.stripe.com/checkout/fulfillment). Opening the success URL alone never authorizes printing.

## 3. Connect the printer and configure the server

Get an API key for your **Prodigi sandbox**. Confirm that its order pause window is off for this first test. The [Prodigi v4 API](https://www.prodigi.com/print-api/docs/v4/) can return a held order with an ID only. The starter leaves a held or problematic order for review.

For a local test, copy `.env.example` to `.env`. On a host, set environment variables in its private settings instead. Generate a private random value for `ASSET_SECRET` with the following command. Keep the result on the server.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| Variable | Value for this walkthrough |
| --- | --- |
| `SHOP_MODE` | `sandbox` |
| `PUBLIC_URL` | Your actual public HTTPS origin |
| `STRIPE_SECRET_KEY` | Test secret key |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the endpoint in step 2 |
| `PRODIGI_API_KEY` | Key for the printer sandbox |
| `ASSET_SECRET` | The newly generated value |
| `DATA_DIR` | `./state` locally or the absolute persistent disk path on a host |
| `PORT` | `4173` locally. On Render let the service set it. |
| `ALLOW_LIVE` | Leave empty |

Run these in the configured environment. For a hosted test, use the service shell for the checks. The host runs the start command for you.

```sh
npm run check
npm run products
npm start
```

- **check** loads settings and local files. Look for `sandbox` and `api.sandbox.prodigi.com`. It cannot validate credentials.
- **products** makes read-only product lookups. It checks for a matching US variant with the configured attributes and default print area. Compare the reported dimensions and recommended pixels with the generated pixels. Verify the size, orientation, paper, shipping quote, trim and coverage in your own account. A match alone does not prove the total cost or quality.
- If a SKU fails, use the [product details and quotes endpoints](https://www.prodigi.com/print-api/docs/v4/) or the printer dashboard. Replace the SKU and attributes in [shop.json](../shop.json) with an available combination, or remove that item. Restart the app. Start with one standard paper print.
- **start** uses [.env settings](../.env.example). Open `/health` at your HTTPS origin. Expect `{"ok":true,"mode":"sandbox"}`. If the page shows live payments, stop immediately.

## 4. Prove that a single order travels the whole way

1. Choose one 8 × 10 print and click **Test checkout**. Confirm the amount and currency on the Stripe page. Use the [Stripe test card](https://docs.stripe.com/testing) `4242 4242 4242 4242` with a future date, a test security code and fictional US shipping details. Only use these in Stripe's test environment.
2. On return, copy the order reference. Look for **Sandbox print submitted**. In Stripe, inspect the paid session and webhook response. The session's `client_reference_id` should match the order reference.
3. In the server directory, run `npm run orders`. Find the matching row. Its `printer` value is the provider order ID. Open it in Prodigi's sandbox and verify the SKU, shipping method and asset download. `submitted` means accepted by the service. Shipment is a separate event.
4. Redeliver that same event from Stripe. You should still have one printer order for that reference. The database coordinates simultaneous attempts, and retries reuse the same [Prodigi idempotency key](https://www.prodigi.com/print-api/docs/v4/).
5. Cancel a second checkout before payment. Verify that there is no second print. A canceled browser session can remain pending until Stripe expires it.

### When a step fails

| Symptom | What to check |
| --- | --- |
| Webhook returns 400 | Endpoint secret and mode, raw request body and system clock. |
| Paid in Stripe, pending in the app | Check delivery, server uptime, persistent disk and the session reference. Run `npm run reconcile -- ORDER_ID` on the server. This retrieves the current session and can release a verified **sandbox** print. |
| Paid, no printer reference | Check the printer dashboard by merchant reference first. A timeout may still have created the order. Resolve any hold or flagged issue there. If a retry is needed, reuse the same reference with `npm run fulfill -- ORDER_ID`. Never create a second checkout as a retry. |
| Printer cannot fetch the PNG | Check that the HTTPS origin still works, the same disk is mounted, and the asset secret has not changed. A login screen in front of the image route blocks the printer. Treat the temporary image link as private. |
| Order cannot be released | Wait two minutes after a crashed attempt. Verify payment, refunds, disputes and the print window. Escalate or refund an unresolved order manually. |
| Server cannot take new checkouts | Review pending sessions with `npm run orders`. Reconcile any missed expiry or payment events. There is a cap of 50 pending checkouts. |

Replace `ORDER_ID` with the shop's UUID. Run operator commands in the same environment and with the same disk as the web service. Never put the operator commands behind a public HTTP endpoint.

## Optional Render setup

In your own [Render web service](https://render.com/docs/web-services), point to your copy of this folder. Choose Node, set `NODE_VERSION` to a supported 22.x release at least 22.14, use `npm ci` for build, `npm start` for start and `/health` for the health check. Use one instance. Set automatic deploys off while you test. [Persistent disks](https://render.com/docs/disks) require a paid service. Review cost before provisioning. Mount a disk at `/var/data` and set `DATA_DIR=/var/data/shop`. The app uses [Render's environment](https://render.com/docs/environment-variables) to bind to its assigned port.

Use the service's HTTPS origin for the Stripe endpoint and `PUBLIC_URL`. Set the sandbox variables in the service environment before starting it. Run the checks above and restart the service once. Confirm that your sandbox order still appears in `npm run orders`. Do not accept payments with an ephemeral database.

## Before anyone pays for a real print

This is a small single-server example. It renders synchronously and uses SQLite. Set request limits at the edge, monitor disk usage and failed webhooks, and test restore from backup. Protect access logs from recording receipt and image URLs. Decide how to handle returns, cancellations, tax, delivery zones, privacy, artwork retention and customer support. Check margins and physical proofs for every product. The glow sample is a grayscale design and requires the right paper.

The server keeps an order reference, timestamp, city, product, amount, status, provider IDs and PNG. A caption can appear in the image. Shipping and email are read from Stripe during release and passed to Prodigi. The app does not save a shipping address or card number in SQLite. Signed print links expire 14 days after payment verification. Submitted artwork is cleared after that period. Review unresolved orders daily. Pending and unreleased artwork remains until resolved, and order records persist. Establish a retention policy before taking customers.

For a separate, intentionally live instance, configure your own public `supportEmail` in `shop.json`, production HTTPS origin, separate storage, fresh asset secret, live Stripe key and live webhook secret, and production Prodigi key. Set `SHOP_MODE=live` and `ALLOW_LIVE=I_ACCEPT_REAL_PAYMENTS` only after you are ready for actual charges. These settings enable real Checkout. Review the matching payment, destination, fulfillment cost and printer dashboard for each paid order. **In live mode, `npm run fulfill -- ORDER_ID` can spend money and order a physical print.** It rechecks payment and requires at least one day left on the signed URL. No webhook automatically releases a live print.
