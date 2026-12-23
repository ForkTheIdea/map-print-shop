const el = (id) => document.getElementById(id)
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const usd = (cents) => money.format(cents / 100)
const modes = {
  demo: [
    'Demo · No payment or printing',
    'Simulate order',
    'Try the entire flow for free. Nothing will be printed.',
  ],
  sandbox: [
    'Sandbox · Test payments only',
    'Test checkout',
    'Use test payment details only. No real charge.',
  ],
  live: ['Live shop · Real payments', 'Continue to checkout', 'You’ll review and pay at checkout.'],
}

async function request(path, body, image = false, signal) {
  const options = { signal, cache: 'no-store' }
  if (body) {
    options.method = 'POST'
    options.headers = { 'Content-Type': 'application/json' }
    options.body = JSON.stringify(body)
  }
  const response = await fetch('/api/' + path, options)
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new Error(problem.error || 'Couldn’t complete the request. Please try again.')
  }
  return image ? response.blob() : response.json()
}

function showMode(mode) {
  el('mode').textContent = modes[mode][0]
  el('mode').classList.toggle('live', mode === 'live')
  el('mode').hidden = false
}

function choices(container, group, items) {
  items.forEach((item, index) => {
    const label = document.createElement('label')
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = group
    radio.value = item.id
    radio.checked = index === 0
    label.append(radio, document.createTextNode(item.name))
    if (group === 'product') {
      const price = document.createElement('span')
      price.className = 'price'
      price.textContent = usd(item.price)
      label.append(price)
    } else {
      radio.style.backgroundColor = item.swatch
    }
    el(container).append(label)
  })
}

function editor({ cities, products, themes, mode }) {
  const form = el('design')
  const checkout = el('checkout')
  const preview = el('preview')
  const caption = el('caption')
  const action = modes[mode][1]
  el('editor').hidden = false
  el('action').textContent = action
  el('explanation').textContent = modes[mode][2]
  for (const city of cities) el('city').add(new Option(city.name + ', ' + city.country, city.id))
  choices('products', 'product', products)
  choices('themes', 'theme', themes)

  let timer,
    active,
    ready,
    previewUrl,
    submitting = false
  function design() {
    const { city, product, theme } = form.elements
    return {
      city: city.value,
      product: product.value,
      theme: theme.value,
      caption: caption.value.trim(),
    }
  }

  async function render(body, signal) {
    let candidate
    try {
      const blob = await request('preview', body, true, signal)
      candidate = URL.createObjectURL(blob)
      const image = new Image()
      image.src = candidate
      await image.decode()
      if (signal.aborted) return
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      previewUrl = candidate
      preview.src = candidate
      preview.hidden = false
      el('progress').textContent = ''
      el('enlarge').hidden = false
      ready = body
      el('review').disabled = checkout.disabled = false
    } catch (error) {
      if (signal.aborted) return
      el('progress').textContent = 'Preview unavailable'
      el('problem').textContent = error.message
      el('problem').hidden = false
      el('retry').hidden = false
    } finally {
      if (candidate && candidate !== previewUrl) URL.revokeObjectURL(candidate)
    }
  }

  function update(event) {
    clearTimeout(timer)
    active?.abort()
    active = new AbortController()
    ready = null
    el('review').disabled = checkout.disabled = true
    preview.hidden = true
    el('problem').hidden = el('retry').hidden = el('enlarge').hidden = true
    const body = design()
    const product = products.find((p) => p.id === body.product)
    const city = cities.find((c) => c.id === body.city)
    el('colors').disabled = product.glow
    el('glow').hidden = !product.glow
    el('place').textContent = city.name + ', ' + city.country
    el('dimensions').textContent = product.width + ' × ' + product.height + ' in'
    el('paper').style.setProperty('--shape', product.width + '/' + product.height)
    el('paper').style.setProperty('--ratio', product.width / product.height)
    el('shipping').textContent = product.shipping ? usd(product.shipping) : 'Free'
    el('total').textContent = usd(product.price + product.shipping)
    el('count').textContent = caption.value.length + ' / 36'
    preview.alt =
      city.name +
      ' map in ' +
      (product.glow ? 'black and white' : themes.find((t) => t.id === body.theme).name) +
      (body.caption ? ' with caption “' + body.caption + '”' : '')
    const invalid = /[^A-Za-zÀ-ÖØ-öø-ÿ0-9 .,!?'’&-]/u.test(caption.value)
    caption.setAttribute('aria-invalid', String(invalid))
    el('caption-error').hidden = !invalid
    if (invalid) {
      el('caption-error').textContent = "Use Latin letters, numbers, spaces or . , ! ? ' ’ & -"
      el('progress').textContent = 'Check your caption'
      return
    }
    el('progress').textContent = 'Preparing preview…'
    timer = setTimeout(() => render(body, active.signal), event?.target === caption ? 350 : 0)
  }

  form.addEventListener('input', update)
  el('retry').addEventListener('click', update)
  function openPreview() {
    el('large').src = previewUrl
    el('large').alt = preview.alt
    el('detail-view').showModal()
  }
  el('enlarge').addEventListener('click', openPreview)
  el('review').addEventListener('click', openPreview)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!ready || submitting) return
    if (JSON.stringify(ready) !== JSON.stringify(design())) return update()
    submitting = true
    form.inert = checkout.disabled = true
    el('action').textContent = 'Opening checkout…'
    el('problem').hidden = true
    try {
      const { url } = await request('checkout', ready)
      const destination = new URL(url, location.origin)
      if (
        destination.origin !== location.origin &&
        destination.origin !== 'https://checkout.stripe.com'
      ) {
        throw new Error('Unexpected checkout address.')
      }
      location.assign(destination)
    } catch (error) {
      el('problem').textContent = error.message
      el('problem').hidden = false
      form.inert = checkout.disabled = submitting = false
      el('action').textContent = action
    }
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      form.inert = submitting = false
      el('action').textContent = action
      update()
    }
  })
  update()
}

function receipt(id) {
  el('receipt').hidden = false
  const show = (title, detail) => {
    el('result').textContent = title
    el('detail').textContent = detail
  }
  if (!id)
    return show('Checkout cancelled', 'You can return to the studio to design another print.')
  el('reference').textContent = 'Order ' + id
  show('Checking your order…', '')
  async function check(remaining = 5) {
    el('refresh').hidden = true
    try {
      const order = await request('orders/' + encodeURIComponent(id))
      showMode(order.mode)
      el('summary').textContent = [order.city, order.product, usd(order.total)].join(' · ')
      const demo = order.mode === 'demo'
      const sandbox = order.mode === 'sandbox'
      if (order.status === 'pending') {
        show('Awaiting payment confirmation', 'Check this page again before placing another order.')
        if (remaining) return setTimeout(() => check(remaining - 1), 2500)
      } else if (order.status === 'expired') {
        return show('Checkout expired', 'This checkout session is no longer active.')
      } else if (order.status === 'failed') {
        show(
          'Order needs attention',
          'Contact the shop with your order number before trying again.',
        )
      } else if (demo) {
        const path = '/api/demo/' + encodeURIComponent(order.id)
        el('file').href = path + '/print.png'
        el('request').href = path + '/request.json'
        el('examples').hidden = false
        return show('Demo complete', 'Your order was simulated. No charge or print was made.')
      } else if (sandbox) {
        if (order.status === 'submitted')
          return show(
            'Sandbox print submitted',
            'The printer accepted the test request. No real payment was taken.',
          )
        show(
          'Test payment received',
          'Waiting for the print sandbox. Check the printer dashboard if this persists.',
        )
        if (remaining) return setTimeout(() => check(remaining - 1), 2500)
      } else if (order.status === 'submitted') {
        return show(
          'Sent for printing',
          'Your order is with the printer. Shipping has yet to be confirmed.',
        )
      } else if (order.status === 'paid') {
        return show(
          'Payment received',
          'The shop will review your order before sending it to print.',
        )
      } else {
        show('Order status unavailable', 'Please check again later.')
      }
    } catch (error) {
      show('Couldn’t check your order', error.message)
    }
    el('refresh').hidden = false
  }
  el('refresh').addEventListener('click', () => check())
  check()
}

try {
  const catalog = await request('catalog')
  el('name').textContent = document.title = catalog.name
  showMode(catalog.mode)
  if (catalog.supportEmail) {
    el('support').textContent = catalog.supportEmail
    el('support').href = 'mailto:' + catalog.supportEmail
    el('support').hidden = false
  }
  const params = new URLSearchParams(location.search)
  if (params.get('order') || params.get('cancelled') === '1') receipt(params.get('order'))
  else editor(catalog)
  el('loading').hidden = true
} catch (error) {
  el('loading').textContent = 'Couldn’t open the studio. ' + error.message
}
