import Stripe from 'stripe'

// Only the server chooses the amount, shipping rate and order reference.
export function checkoutParams(order, origin) {
  const { id, product, city } = order
  return {
    mode: 'payment',
    payment_method_types: ['card'],
    client_reference_id: id,
    metadata: { orderId: id },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: product.price,
          product_data: { name: city + ' · ' + product.name },
        },
      },
    ],
    shipping_address_collection: { allowed_countries: ['US'] },
    shipping_options: [
      {
        shipping_rate_data: {
          type: 'fixed_amount',
          display_name: 'Standard',
          fixed_amount: { currency: 'usd', amount: product.shipping },
        },
      },
    ],
    success_url: origin + '/?order=' + id,
    cancel_url: origin + '/?cancelled=1',
  }
}

// A signed event is a signal to check Stripe again, not proof by itself.
export function verifyPayment(order, session, mode) {
  const intent = session.payment_intent
  const charge = intent?.latest_charge
  if (
    session.id !== order.session ||
    session.client_reference_id !== order.id ||
    session.metadata?.orderId !== order.id ||
    session.mode !== 'payment' ||
    session.livemode !== (mode === 'live') ||
    session.status !== 'complete' ||
    session.payment_status !== 'paid' ||
    session.currency !== 'usd' ||
    session.amount_subtotal !== order.product.price ||
    session.amount_total !== order.total ||
    intent?.status !== 'succeeded' ||
    intent.amount_received !== order.total ||
    charge?.paid !== true ||
    charge.amount_refunded !== 0 ||
    charge.disputed !== false
  )
    throw Error('Payment could not be verified')
  const ship = session.collected_information?.shipping_details ?? session.shipping_details
  const a = ship?.address
  if (
    !ship?.name ||
    !a?.line1 ||
    !a.city ||
    !a.postal_code ||
    !a.state ||
    a.country !== 'US' ||
    !session.customer_details?.email
  )
    throw Error('Missing US shipping details')
  return {
    name: ship.name,
    email: session.customer_details.email,
    address: {
      line1: a.line1,
      line2: a.line2 || undefined,
      townOrCity: a.city,
      stateOrCounty: a.state,
      postalOrZipCode: a.postal_code,
      countryCode: a.country,
    },
  }
}

export function printPayload({ id, product }, recipient, url) {
  return {
    merchantReference: id,
    idempotencyKey: id,
    shippingMethod: 'Standard',
    recipient,
    items: [
      {
        merchantReference: id,
        sku: product.sku,
        copies: 1,
        sizing: 'fitPrintArea',
        attributes: product.attributes,
        assets: [{ printArea: 'default', url }],
      },
    ],
  }
}

export function providers(cfg, { stripe, send = fetch } = {}) {
  if (cfg.mode === 'demo') return null
  stripe ??= new Stripe(cfg.stripeKey, { maxNetworkRetries: 1, timeout: 8000 })
  const sessions = stripe.checkout.sessions
  return {
    create: (order) =>
      sessions.create(checkoutParams(order, cfg.origin), { idempotencyKey: order.id }),
    retrieve: (id) => sessions.retrieve(id, { expand: ['payment_intent.latest_charge'] }),
    event: (raw, signature) => stripe.webhooks.constructEvent(raw, signature, cfg.webhookSecret),
    async print(payload) {
      const response = await send(cfg.prodigiURL, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json', 'X-API-Key': cfg.prodigiKey },
        body: JSON.stringify(payload),
      })
      if (!response.ok) throw Error('Print service returned HTTP ' + response.status)
      const data = await response.json()
      if (
        !data.order?.id ||
        data.order.merchantReference !== payload.merchantReference ||
        !['created', 'alreadyexists'].includes(data.outcome?.toLowerCase()) ||
        data.order.status?.issues?.length ||
        data.order.status?.stage === 'Cancelled'
      )
        throw Error('Check the print service dashboard')
      return data.order.id
    },
  }
}

// Read-only catalog check. This never creates a quote or an order.
export async function inspectProduct(cfg, p, send = fetch) {
  if (cfg.mode === 'demo') throw Error('No provider in demo mode')
  const url = new URL('products/' + encodeURIComponent(p.sku), cfg.prodigiURL)
  const response = await send(url, {
    method: 'GET',
    headers: { 'X-API-Key': cfg.prodigiKey },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw Error('Product lookup failed')
  const { product } = await response.json()
  const variant = product.variants.find(
    (v) =>
      v.shipsTo?.includes('US') &&
      Object.entries(p.attributes).every(([k, value]) => v.attributes?.[k] === value) &&
      Object.keys(v.attributes || {}).every((k) => Object.hasOwn(p.attributes, k)),
  )
  const area = variant?.printAreaSizes?.default
  const match =
    product.sku.toUpperCase() === p.sku.toUpperCase() &&
    !!area &&
    !Object.entries(product.printAreas || {}).some(([key, a]) => key !== 'default' && a.required)
  return {
    match,
    dimensions: product.productDimensions,
    availableAttributes: product.attributes,
    recommendedPixels: area,
    generatedPixels: [p.width * 300, p.height * 300],
  }
}
