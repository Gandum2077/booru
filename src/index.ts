/**
 * @packageDocumentation
 * @module Index
 */

import Booru, {
  type BooruCredentials,
  type BooruRequestOptions,
} from './boorus/Booru'
import Derpibooru from './boorus/Derpibooru'
import XmlBooru from './boorus/XmlBooru'
import { type AnySite, BooruError, sites } from './Constants'
import { deprecate } from './runtime/node'
import Post from './structures/Post'
import type SearchParameters from './structures/SearchParameters'
import SearchResults from './structures/SearchResults'
import Site from './structures/Site'
import type TagListParameters from './structures/TagListParameters'
import type TagListResults from './structures/TagListResults'
import { resolveSite } from './Utils'

const BooruTypes: Record<string, typeof Booru> = {
  derpi: Derpibooru,
  xml: XmlBooru,
}

const booruCache: Partial<Record<AnySite, Booru>> = {}

/**
 * Create a new booru, if special type, use that booru, else use default Booru
 *
 * @param booruSite The site to use
 * @param credentials The credentials to use, if any
 * @param options Options for API requests
 * @return A new booru
 */
function booruFrom(
  booruSite: Site,
  credentials?: BooruCredentials,
  options?: BooruRequestOptions,
): Booru {
  return new (
    booruSite.type !== undefined && BooruTypes[booruSite.type]
      ? BooruTypes[booruSite.type]
      : Booru
  )(booruSite, credentials, options)
}

function booruForRequest(
  site: AnySite,
  credentials: BooruCredentials,
  options: BooruRequestOptions,
): Booru {
  if (options.cookie !== undefined) {
    return booruFrom(new Site(sites[site]), credentials, options)
  }

  const booru =
    booruCache[site] ?? booruFrom(new Site(sites[site]), credentials)
  booruCache[site] = booru
  booru.credentials = credentials
  return booru
}

/**
 * Create a new booru to search with
 *
 * @constructor
 * @param {String} site The {@link Site} domain (or alias of it) to create a booru from
 * @param {BooruCredentials} credentials The credentials to use on this booru
 * @param {BooruRequestOptions} options Options for API requests
 * @return {Booru} A booru to use
 */
function booruForSite(
  site: string,
  credentials?: BooruCredentials,
  options?: BooruRequestOptions,
): Booru {
  const rSite = resolveSite(site)

  if (!rSite) throw new BooruError('Site not supported')

  const booruSite = new Site(sites[rSite])

  // If special type, use that booru, else use default Booru
  return booruFrom(booruSite, credentials, options)
}

export { booruForSite as forSite }
export default booruForSite

export interface BooruSearch extends SearchParameters, BooruRequestOptions {
  credentials?: BooruCredentials
}

export interface BooruPostCountOptions extends BooruRequestOptions {
  credentials?: BooruCredentials
}

export interface BooruTagList extends TagListParameters, BooruRequestOptions {
  credentials?: BooruCredentials
}

/**
 * Searches a site for images with tags and returns the results
 * @param {String} site The site to search
 * @param {String[]|String} [tags=[]] Tags to search with
 * @param {BooruSearch} [searchOptions={}] The options for searching
 * @return {Promise<SearchResults>} A promise with the images as an array of objects
 *
 * @example
 * ```
 * const Booru = require('booru')
 * // Returns a promise with the latest cute glace pic from e926
 * Booru.search('e926', ['glaceon', 'cute'])
 * ```
 */
export function search(
  site: string,
  tags: string[] | string = [],
  {
    limit = 1,
    random = false,
    page = 0,
    showUnavailable,
    credentials = {},
    cookie,
  }: BooruSearch = {},
): Promise<SearchResults> {
  const rSite = resolveSite(site)

  if (typeof limit === 'string') {
    limit = Number.parseInt(limit, 10)
  }

  if (rSite === null) {
    throw new BooruError('Site not supported')
  }

  if (!Array.isArray(tags) && typeof tags !== 'string') {
    throw new BooruError('`tags` should be an array or string')
  }

  if (typeof limit !== 'number' || Number.isNaN(limit)) {
    throw new BooruError('`limit` should be an int')
  }

  return booruForRequest(rSite, credentials, { cookie }).search(tags, {
    limit,
    random,
    page,
    showUnavailable,
  })
}

/**
 * Gets the total number of posts for specific tags
 * @param {String} site The site to search
 * @param {String[]|String} [tags=[]] Tags to check the count for
 * @param {BooruPostCountOptions} [options={}] The request options
 * @return {Promise<number>} A promise with the total number of posts
 *
 * @example
 * ```
 * const Booru = require('booru')
 * // Returns the total amount of posts for 'cat' on Danbooru
 * const count = await Booru.postCount('danbooru', ['cat'])
 * ```
 */
export function postCount(
  site: string,
  tags: string[] | string = [],
  { credentials = {}, cookie }: BooruPostCountOptions = {},
): Promise<number> {
  const rSite = resolveSite(site)

  if (rSite === null) {
    throw new BooruError('Site not supported')
  }

  if (!Array.isArray(tags) && typeof tags !== 'string') {
    throw new BooruError('`tags` should be an array or string')
  }

  return booruForRequest(rSite, credentials, { cookie }).getPostCount(tags)
}

/**
 * Get a list of tags from a site
 * @param {String} site The site to get the tags from
 * @param {BooruTagList} [options={}] The options for the tag list
 * @return {Promise<TagListResults>} A promise with the tags as an array of objects
 *
 * @example
 * ```
 * const Booru = require('booru')
 * // Returns a promise with the first 100 tags from e926
 * Booru.tagList('e926')
 * ```
 */
export function tagList(
  site: string,
  { limit = 1, page = 0, credentials = {}, cookie }: BooruTagList = {},
): Promise<TagListResults> {
  const rSite = resolveSite(site)

  if (rSite === null) {
    throw new BooruError('Site not supported')
  }

  return booruForRequest(rSite, credentials, { cookie }).tagList({
    limit,
    page,
  })
}

const deprecatedCommonfy = deprecate(
  () => {},
  'Common is now deprecated, just access the properties directly',
)

/**
 * Deprecated, now a noop
 * <p>This will be removed *soon* please stop using it</p>
 * <p>Just access <code>&lt;{@link Post}&gt;.prop</code>, no need to commonfy anymore
 *
 * @deprecated Just use <code>&lt;{@link Post}&gt;.prop</code> instead
 * @param  {Post[]} images   Array of {@link Post} objects
 * @return {Promise<Post[]>} Array of {@link Post} objects
 */
export function commonfy(images: Post[]): Promise<Post[]> {
  deprecatedCommonfy()
  return Promise.resolve(images)
}

export { Booru as BooruClass } from './boorus/Booru'
export { BooruError, sites } from './Constants'
export { resolveSite } from './Utils'
export { Derpibooru, Post, SearchResults, Site, XmlBooru }
export type { BooruCredentials, BooruRequestOptions, SearchParameters }
