'use strict'

const memoize = require('@keyvhq/memoize')
const reachableUrl = require('reachable-url')
const dns = require('dns')

const SVG_MIME_TYPE = 'image/svg+xml'

const isHttps = url => {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

const parseTag = tag => {
  const [name, ...rest] = tag.split('=')
  return [name.trim().toLowerCase(), rest.join('=').trim()]
}

const parseTags = record => record.split(';').map(parseTag)

const isBimi = ([[name, value]]) =>
  name === 'v' && value.toLowerCase() === 'bimi1'

/**
 * `l` is https only, and an empty one is a declination: the domain opting out
 * of publishing a logo. Both leave nothing to resolve.
 *
 * https://datatracker.ietf.org/doc/html/draft-blank-ietf-bimi-02#section-4.2
 */
const toLocation = tags => {
  const location = tags.find(([name]) => name === 'l')?.[1]
  return isHttps(location) ? location : undefined
}

const toHostname = (domain, selector) => `${selector}._bimi.${domain}`

const NO_RECORD_CODES = new Set(['ENODATA', 'ENOTFOUND'])

/**
 * Other TXT records can share the hostname, so they are discarded rather than
 * read as an absent record. What remains has to be a single record, so a second
 * one cannot override the first, including its declination.
 *
 * https://datatracker.ietf.org/doc/html/draft-blank-ietf-bimi-02#section-7.2
 */
const getLocation = async (hostname, resolveTxt) => {
  const answers = await resolveTxt(hostname).catch(error => {
    if (NO_RECORD_CODES.has(error.code)) return []
    throw error
  })
  const records = answers
    .map(answer => parseTags(answer.join('')))
    .filter(isBimi)
  return records.length === 1 ? toLocation(records[0]) : undefined
}

const isSvg = ({ headers }) =>
  headers['content-type']?.split(';')[0].trim().toLowerCase() === SVG_MIME_TYPE

/**
 * The record location is verified to be https when parsed, but redirects are
 * followed, so the URL that ends up being served has to be checked again.
 */
const toLogoUrl = response =>
  reachableUrl.isReachable(response) && isSvg(response) && isHttps(response.url)
    ? response.url
    : undefined

const defaultResolveLogoUrl = async (logoUrl, gotOpts) =>
  toLogoUrl(await reachableUrl(logoUrl, gotOpts))

const RETRYABLE_CLIENT_ERRORS = new Set([408, 429])

/**
 * reachable-url answers a 404 of its own when nothing answered, and only a
 * response got received carries `isFromCache`.
 */
const isFailedDownload = ({ isFromCache, statusCode }) =>
  isFromCache === undefined ||
  statusCode >= 500 ||
  RETRYABLE_CLIENT_ERRORS.has(statusCode)

const resolveOrReject = async (logoUrl, gotOpts) => {
  const response = await reachableUrl(logoUrl, gotOpts)
  if (isFailedDownload(response)) throw new Error('The logo download failed')
  return toLogoUrl(response)
}

const createGetLogo = ({
  gotOpts,
  keyvOpts,
  resolveLogoUrl = defaultResolveLogoUrl,
  resolveTxt = dns.promises.resolveTxt,
  selector = 'default'
} = {}) => {
  const resolve =
    resolveLogoUrl === defaultResolveLogoUrl ? resolveOrReject : resolveLogoUrl

  const getLogo = async hostname => {
    const location = await getLocation(hostname, resolveTxt)
    if (location) return resolve(location, gotOpts)
  }

  const fn = memoize(getLogo, keyvOpts, {
    value: value => (value === undefined ? null : value)
  })

  /**
   * An absent logo and a failed lookup are the same answer here, so a rejection
   * resolves as `undefined` rather than propagating: a caller reading a logo has
   * nothing to do with a DNS or download failure other than move on. Only the
   * absence is cached, so a failure is retried on the next call.
   *
   * A `TypeError` is not one of those failures: it is the options being wrong,
   * and swallowing it turns a misconfigured instance into one that answers
   * `undefined` for every domain forever.
   */
  return domain =>
    fn(toHostname(domain, selector))
      .then(value => (value === null ? undefined : value))
      .catch(error => {
        if (error instanceof TypeError) throw error
      })
}

module.exports = createGetLogo
module.exports.resolveLogoUrl = defaultResolveLogoUrl
module.exports.toLogoUrl = toLogoUrl
