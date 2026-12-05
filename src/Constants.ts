/**
 * @packageDocumentation
 * @module Constants
 */

import type { RequestInit } from 'undici'
import type { BooruCredentials } from './boorus/Booru'
import type Site from './structures/Site'
import type SiteInfo from './structures/SiteInfo'
import { querystring } from './Utils'

const siteJson = require('./sites.json')
const packageJson = require('../package.json')

export type AnySite =
  | 'e621.net'
  | 'e926.net'
  | 'hypnohub.net'
  | 'danbooru.donmai.us'
  | 'konachan.com'
  | 'konachan.net'
  | 'yande.re'
  | 'gelbooru.com'
  | 'rule34.xxx'
  | 'safebooru.org'
  | 'tbib.org'
  | 'xbooru.com'
  | 'rule34.paheal.net'
  | 'derpibooru.org'
  | 'realbooru.com'

const longRatingTags = new Map([
  ['rating:e', 'rating:explicit'],
  ['rating:q', 'rating:questionable'],
  ['rating:s', 'rating:safe'],
])

const shortRatingTags = new Map([
  ['rating:explicit', 'rating:e'],
  ['rating:questionable', 'rating:q'],
  ['rating:safe', 'rating:s'],
])

/**
 * A map of site url/{@link SiteInfo}
 */
export const sites = siteJson as Record<AnySite, SiteInfo>

/**
 * Custom error type for when the boorus error or for user-side error, not my code (probably)
 * <p>The name of the error is 'BooruError'
 * @type {Error}
 */
export class BooruError extends Error {
  constructor(message: string | Error) {
    super(message instanceof Error ? message.message : message)

    if (message instanceof Error) {
      this.stack = message.stack ?? '<No Stack>'
    } else {
      Error.captureStackTrace(this, BooruError)
    }

    this.name = 'BooruError'
  }
}

/**
 * The user-agent to use for searches
 * @private
 */
export const USER_AGENT = `booru/${packageJson.version} (+https://github.com/AtoraSuunva/booru)`

/**
 * Uses the site's rating metatag syntax.
 *
 * @private
 */
function normalizeRatingTags(site: Site, tags: string[]): string[] {
  const replacements = site.shortRatingTags ? shortRatingTags : longRatingTags
  return tags.map((tag) => {
    const rating = tag.toLowerCase()
    if (
      site.domain === 'gelbooru.com' &&
      (rating === 'rating:s' ||
        rating === 'rating:safe' ||
        rating === 'rating:g')
    ) {
      return 'rating:general'
    }
    return replacements.get(rating) ?? tag
  })
}

/**
 * Create a full uri to search with
 *
 * @private
 * @param {string} domain The domain to search
 * @param {Site} site The site to search
 * @param {string[]} [tags=[]] The tags to search for
 * @param {number} [limit=100] The limit for images to return
 * @param {number} [page=0] The page to get
 * @param {BooryCredentials} [credentials] The credentials to use for the search, appended to the querystring
 */
export function searchURI(
  site: Site,
  tags: string[] = [],
  limit = 100,
  page = 0,
  credentials: BooruCredentials = {},
): string {
  const query = querystring(
    {
      [site.tagQuery]: normalizeRatingTags(site, tags),
      limit,
      [site.paginate]: site.normalizePage(page),
      ...credentials,
    },
    {
      arrayJoin: site.tagJoin,
    },
  )

  return `http${site.insecure ? '' : 's'}://${site.domain}${site.api.search}${query}`
}

/**
 * Create a full uri to search with
 *
 * @private
 * @param {string} domain The domain to search
 * @param {Site} site The site to search
 * @param {string[]} [tags=[]] The tags to search for
 * @param {number} [limit=100] The limit for images to return
 * @param {number} [page=0] The page to get
 * @param {BooryCredentials} [credentials] The credentials to use for the search, appended to the querystring
 */
export function postCountURI(
  site: Site,
  tags: string[] = [],
  limit = 1,
  credentials: BooruCredentials = {},
): string {
  const query = querystring(
    {
      [site.tagQuery]: normalizeRatingTags(site, tags),
      limit,
      ...credentials,
    },
    {
      arrayJoin: site.tagJoin,
    },
  )

  return `http${site.insecure ? '' : 's'}://${site.domain}${site.api.postCount}${query}`
}

export function tagListURI(
  site: Site,
  limit = 100,
  page = 0,
  credentials: BooruCredentials = {},
): string {
  const query = querystring({
    limit,
    [site.paginate]: site.normalizePage(page),
    ...credentials,
  })

  return `http${site.insecure ? '' : 's'}://${site.domain}${site.api.tagList}${query}`
}

/**
 * The default options to use for requests
 * <p>I could document this better but meh
 *
 * @private
 */
export const defaultOptions: RequestInit = {
  headers: {
    Accept: 'application/json, application/xml;q=0.9, */*;q=0.8',
    'User-Agent': USER_AGENT,
  },
}
