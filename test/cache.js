'use strict'

const { default: listen } = require('async-listen')
const { createServer, request } = require('http')
const { promisify } = require('util')
const test = require('ava').default

const createGetLogo = require('../src')
const { LOGO_URL, RECORD, countCalls, createResolveTxt } = require('./helpers')

const REQUEST_TIMEOUT = 3000

const svg = (_, res) => {
  res.writeHead(200, {
    'content-type': 'image/svg+xml',
    'cache-control': 'max-age=60'
  })
  res.end('<svg xmlns="http://www.w3.org/2000/svg" />')
}

const status = statusCode => (_, res) => {
  res.writeHead(statusCode, { 'content-type': 'image/svg+xml' })
  res.end()
}

const png = (_, res) => {
  res.writeHead(200, { 'content-type': 'image/png' })
  res.end()
}

const hang = () => {}

const reset = req => req.socket.destroy()

const runServer = async (t, handler) => {
  const server = createServer((req, res) => {
    origin.requests++
    origin.handler(req, res)
  })
  const origin = { handler, requests: 0 }
  origin.url = await listen(server, { port: 0, host: '127.0.0.1' })
  t.teardown(() => {
    server.closeAllConnections()
    return promisify(server.close.bind(server))()
  })
  return origin
}

const closedPortUrl = async () => {
  const server = createServer()
  const url = await listen(server, { port: 0, host: '127.0.0.1' })
  await promisify(server.close.bind(server))()
  return url
}

const routeTo = origin => ({
  retry: 0,
  timeout: REQUEST_TIMEOUT,
  request: (url, { agent, ...options }, callback) => {
    const { hostname, port } = new URL(origin.url)
    return request(
      {
        ...options,
        protocol: 'http:',
        hostname,
        host: hostname,
        port,
        path: url.pathname
      },
      callback
    )
  }
})

const setup = async (t, handler, { gotOpts, ...options } = {}) => {
  const origin = await runServer(t, handler)
  const resolveTxt = countCalls(
    createResolveTxt({ 'default._bimi.microlink.io': [[RECORD]] })
  )
  const getLogo = createGetLogo({
    resolveTxt,
    gotOpts: { ...routeTo(origin), ...gotOpts },
    ...options
  })
  return { origin, resolveTxt, getLogo: () => getLogo('microlink.io') }
}

const FAILURES = [
  ['a timeout', hang],
  ['a reset connection', reset],
  ['a 408', status(408)],
  ['a 429', status(429)],
  ['a 500', status(500)],
  ['a 503', status(503)]
]

for (const [name, handler] of FAILURES) {
  test(`look the logo up again after ${name}`, async t => {
    const { origin, resolveTxt, getLogo } = await setup(t, handler)

    t.is(await getLogo(), undefined)
    origin.handler = svg
    t.is(await getLogo(), LOGO_URL)
    t.is(resolveTxt.calls, 2)
  })
}

test('look the logo up again after a refused connection', async t => {
  const { origin, resolveTxt, getLogo } = await setup(t, svg)
  const { url } = origin

  origin.url = await closedPortUrl()
  t.is(await getLogo(), undefined)
  origin.url = url
  t.is(await getLogo(), LOGO_URL)
  t.is(resolveTxt.calls, 2)
})

test('look the logo up again when got refuses an option', async t => {
  const { resolveTxt, getLogo } = await setup(t, svg, {
    gotOpts: { retry: 'twice' }
  })

  t.is(await getLogo(), undefined)
  t.is(await getLogo(), undefined)
  t.is(resolveTxt.calls, 2)
})

test('look the logo up again when the default resolveLogoUrl is passed', async t => {
  const { origin, getLogo } = await setup(t, status(503), {
    resolveLogoUrl: createGetLogo.resolveLogoUrl
  })

  t.is(await getLogo(), undefined)
  origin.handler = svg
  t.is(await getLogo(), LOGO_URL)
})

const ABSENCES = [
  ['a 403', status(403)],
  ['a 404', status(404)],
  ['a 410', status(410)],
  ['a logo that is not a SVG', png]
]

for (const [name, handler] of ABSENCES) {
  test(`cache the absence after ${name}`, async t => {
    const { origin, resolveTxt, getLogo } = await setup(t, handler)

    t.is(await getLogo(), undefined)
    origin.handler = svg
    t.is(await getLogo(), undefined)
    t.is(resolveTxt.calls, 1)
    t.is(origin.requests, 1)
  })
}

test('give the logo the got cache answers', async t => {
  const gotOpts = { cache: new Map() }
  const { origin, getLogo } = await setup(t, svg, { gotOpts })
  t.is(await getLogo(), LOGO_URL)

  const getLogoAgain = createGetLogo({
    resolveTxt: createResolveTxt({
      'default._bimi.microlink.io': [[RECORD]]
    }),
    gotOpts: { ...routeTo(origin), ...gotOpts }
  })

  t.is(await getLogoAgain('microlink.io'), LOGO_URL)
  t.is(origin.requests, 1)
})
