import createGetLogo = require('../../src')

declare const response: import('got', { with: { 'resolution-mode': 'import' } }).Response
createGetLogo.toLogoUrl(response)

createGetLogo({ gotOpts: { timeout: 1000, retry: 0, maxBody: 1 } })
createGetLogo({ gotOpts: { timeout: { request: 1000 }, retry: { limit: 0 } } })
createGetLogo({ gotOpts: { dnsLookup: undefined }, keyvOpts: { ttl: 1000 } })
createGetLogo.resolveLogoUrl('https://cdn.microlink.io', { timeout: 1000 })

// @ts-expect-error got 16 renamed `lookup` to `dnsLookup`
createGetLogo({ gotOpts: { lookup: undefined } })

createGetLogo.toLogoUrl({
  statusCode: 200,
  url: 'https://cdn.microlink.io',
  // @ts-expect-error `content-type` is read as a single value
  headers: { 'content-type': ['image/svg+xml'] }
})
