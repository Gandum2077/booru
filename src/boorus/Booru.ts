/**
 * @packageDocumentation
 * @module Boorus
 */

import { fetch, Headers } from 'undici'
import {
  BooruError,
  defaultOptions,
  postCountURI,
  searchURI,
  tagListURI,
} from '../Constants'
import type InternalSearchParameters from '../structures/InternalSearchParameters'
import Post from '../structures/Post'
import type SearchParameters from '../structures/SearchParameters'
import SearchResults from '../structures/SearchResults'
import type Site from '../structures/Site'
import Tag from '../structures/Tag'
import TagListResults from '../structures/TagListResults'
import {
  jsonifyPosts,
  jsonifyTags,
  resolveSite,
  shuffle,
  tryParseJSON,
} from '../Utils'

// Shut up the compiler
// This attempts to find and use the native browser fetch, if possible
// Fixes https://github.com/AtoraSuunva/booru/issues/51
declare const window: any
const resolvedFetch: typeof fetch =
  typeof window !== 'undefined' ? window.fetch.bind(window) : fetch

export type BooruCredentials = Record<string, string>

export interface BooruRequestOptions {
  /** Application cookies in Cookie header format, for Node HTTPS requests. */
  cookie?: string | undefined
}

interface SearchUrlParams {
  tags: string[]
  limit: number
  page: number
}

interface TagsURLParams {
  limit?: number | undefined
  page?: number | undefined
}

function apiError(data: unknown): string | undefined {
  if (typeof data === 'string') return data || undefined
  if (!data || typeof data !== 'object') return

  const { success, message, reason, error } = data as Record<string, unknown>
  if (success === true) return

  return (
    [message, reason, error].find(
      (value): value is string => typeof value === 'string' && value.length > 0,
    ) ?? (success === false ? 'The booru reported an API error' : undefined)
  )
}

/*
 - new Booru
 => Constructor, params {name, {nsfw, {search, postView, ...}, random}, {apiTokens...}}
 => .search([tags...], {limit, random})
 => .postView(id)
 => .site
 */

/**
 * A basic, JSON booru
 * @example
 * ```
 * const Booru = require('booru')
 * // Aliases are supported
 * const e9 = Booru('e9')
 *
 * // You can then search the site
 * const imgs = await e9.search(['cat', 'cute'], {limit: 3})
 *
 * // And use the images
 * imgs.forEach(i => console.log(i.fileUrl))
 *
 * // Or access other methods on the Booru
 * e9.postView(imgs[0].id)
 * ```
 */
export class Booru {
  /** The domain of the booru */
  public domain: string
  /** The site object representing this booru */
  public site: Site
  /** The credentials to use for this booru */
  public credentials?: BooruCredentials | undefined
  #cookieRequest?: { origin: string; headers: Headers }

  /**
   * Create a new booru from a site
   *
   * @private
   * @param site The site to use
   * @param credentials Credentials for the API
   * @param options Options for API requests
   */
  constructor(
    site: Site,
    credentials?: BooruCredentials,
    { cookie }: BooruRequestOptions = {},
  ) {
    const domain = resolveSite(site.domain)

    if (domain === null) {
      throw new Error(`Invalid site passed: ${site.domain}`)
    }

    this.domain = domain
    this.site = site
    this.credentials = credentials

    if (cookie !== undefined) {
      if (typeof window !== 'undefined' || site.insecure) {
        throw new BooruError('Custom cookies require Node.js and HTTPS')
      }
      this.#cookieRequest = {
        origin: `https://${site.domain}`,
        headers: this.cookieHeaders(cookie),
      }
    }
  }

  private cookieHeaders(cookie: string): Headers {
    if (typeof cookie !== 'string') {
      throw new BooruError('Expected a Cookie header string')
    }

    const headers = new Headers(defaultOptions.headers)
    try {
      headers.set('Cookie', cookie)
    } catch {
      throw new BooruError('Invalid Cookie header')
    }

    for (const pair of cookie.split(';')) {
      const match = /^([!#$%&'*+.^_`|~\w-]+)=(.*)$/.exec(pair.trim())
      if (!match) {
        throw new BooruError(
          'Expected Cookie header pairs in name=value format',
        )
      }
      const [, name, value] = match
      // RFC 6265 cookie-octets exclude ambiguous separators and whitespace.
      const unquotedValue = value.replace(/^"(.*)"$/, '$1')
      if (
        !/^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/.test(unquotedValue)
      ) {
        throw new BooruError('Invalid Cookie header value')
      }
      if (/^(?:cf_clearance$|__cf_bm$|(?:__)?cf_chl_)/i.test(name)) {
        throw new BooruError('Cloudflare challenge cookies are unsupported')
      }
    }
    return headers
  }

  #fetch(url: string): ReturnType<typeof fetch> {
    const cookieRequest = this.#cookieRequest
    if (!cookieRequest) {
      return resolvedFetch(url, defaultOptions)
    }
    if (new URL(url).origin !== cookieRequest.origin) {
      throw new BooruError(
        'Cookie request origin must match the configured site',
      )
    }

    // Undici removes the Cookie header on redirects to a different origin.
    return fetch(url, { ...defaultOptions, headers: cookieRequest.headers })
  }

  async #request(url: string): Promise<string> {
    const response = await this.#fetch(url)
    const body = (await response.text()).trim()
    if (
      response.headers.get('cf-mitigated') === 'challenge' ||
      (response.status === 503 && body.includes('cf-browser-verification'))
    ) {
      throw new BooruError(
        `Received a Cloudflare browser challenge (HTTP ${response.status}) from ${this.site.domain}`,
      )
    }

    if (!response.ok) {
      let message: string | undefined
      try {
        message = apiError(tryParseJSON(body))
      } catch {
        // Non-JSON error pages still have a meaningful HTTP status.
      }
      throw new BooruError(
        `Received HTTP ${response.status} from booru ${this.site.domain}${message ? `: ${message}` : ''}`,
      )
    }
    return body
  }

  protected normalizeTags(tags: string | string[]): string[] {
    if (!Array.isArray(tags)) {
      return [tags]
    }

    return tags.slice()
  }

  /**
   * Search for images on this booru
   * @param {String|String[]} tags The tag(s) to search for
   * @param {SearchParameters} searchArgs The arguments for the search
   * @return {Promise<SearchResults>} The results as an array of Posts
   */
  public async search(
    tags: string | string[],
    {
      limit = 1,
      random = false,
      page = 0,
      showUnavailable = false,
    }: SearchParameters = {},
  ): Promise<SearchResults> {
    page = this.site.normalizePage(page)
    const fakeLimit: number = random && !this.site.random ? 100 : 0
    const tagArray = this.normalizeTags(tags)

    try {
      const searchResult = await this.doSearchRequest(tagArray, {
        limit,
        random,
        page,
        showUnavailable,
      })
      return this.parseSearchResult(searchResult, {
        fakeLimit,
        tags: tagArray,
        limit,
        random,
        page,
        showUnavailable,
      })
    } catch (err) {
      if (err instanceof Error) {
        throw new BooruError(err)
      }

      throw err
    }
  }

  /**
   * Gets the total number of posts for a specific tag or tag combination
   * @param {String|String[]} tags The tag(s) to search for
   * @return {Promise<number>} The total number of posts
   */
  public async getPostCount(tags: string | string[]): Promise<number> {
    const tagArray = this.normalizeTags(tags)

    try {
      const postCountResult = await this.doPostCountRequest(tagArray, {
        limit: 1,
      })

      return postCountResult
    } catch (err) {
      if (err instanceof Error) {
        throw new BooruError(err)
      }

      throw err
    }
  }

  /**
   * Gets the url you'd see in your browser from a post id for this booru
   *
   * @param {String} id The id to get the postView for
   * @return {String} The url to the post
   */
  public postView(id: string | number): string {
    if (typeof id === 'string' && Number.isNaN(Number.parseInt(id, 10))) {
      throw new BooruError(`Not a valid id for postView: ${id}`)
    }

    return `http${this.site.insecure ? '' : 's'}://${this.domain}${
      this.site.api.postView
    }${id}`
  }

  /**
   * Gets a list of tags from the booru
   * @param {Partial<TagsURLParams>} [params] The parameters for the tags list
   * @param {number} [params.limit=100] The limit of tags to return
   * @param {number} [params.page=1] The page of tags to return
   * @return {Promise<any[]>} A promise with the tags as an array
   */
  public async tagList({
    limit = 100,
    page = 1,
  }: Partial<TagsURLParams> = {}): Promise<TagListResults> {
    page = this.site.normalizePage(page)
    const url = this.getTagListUrl({ limit, page })
    const data = await this.#request(url)
    // Some boorus return XML even when JSON is requested.
    let tags: unknown
    try {
      tags = tryParseJSON(data)
    } catch {
      tags = jsonifyTags(data)
    }
    return this.parseTagListResult(tags, { limit, page })
  }

  /**
   * The internal & common searching logic, pls dont use this use .search instead
   *
   * @protected
   * @param {String[]|String} tags The tags to search with
   * @param {InternalSearchParameters} searchArgs The arguments for the search
   * @return {Promise<Object>}
   */
  protected async doSearchRequest(
    tags: string[],
    {
      uri = null,
      limit = 1,
      random = false,
      page = 0,
    }: InternalSearchParameters = {},
  ): Promise<any> {
    // Used for random on sites without order:random
    let fakeLimit: number | undefined
    let searchTags = tags.slice()

    if (random) {
      if (this.site.random) {
        searchTags.push('order:random')
      } else {
        fakeLimit = 100
      }
    }

    if (this.site.defaultTags) {
      searchTags = searchTags.concat(
        this.site.defaultTags.filter((v) => !searchTags.includes(v)),
      )
    }

    const fetchuri =
      uri ??
      this.getSearchUrl({ tags: searchTags, limit: fakeLimit ?? limit, page })

    const data = await this.#request(fetchuri)
    if (
      data &&
      (this.site.type === 'xml' ||
        /^<(?:\?xml\b|posts\b|error\b|response\b)/.test(data))
    ) {
      return jsonifyPosts(data).posts
    }
    return tryParseJSON(data)
  }

  /**
   * The internal & common postCount logic, pls dont use this use .postCount instead
   *
   * @protected
   * @param {String[]|String} tags The tags to search with
   * @param {InternalSearchParameters} searchArgs The arguments for the search
   * @return {Promise<Object>}
   */
  protected async doPostCountRequest(
    tags: string[],
    { uri = null, limit = 1 }: InternalSearchParameters = {},
  ): Promise<number> {
    let searchTags = tags.slice()

    if (this.site.defaultTags) {
      searchTags = searchTags.concat(
        this.site.defaultTags.filter((v) => !searchTags.includes(v)),
      )
    }

    const fetchuri = uri ?? this.getPostCountUrl({ tags: searchTags, limit })

    const data = await this.#request(fetchuri)
    return this.getPostCountNumber(this.site.postCountType, data)
  }

  private getPostCountNumber(
    postCountType: Site['postCountType'],
    data: string,
  ) {
    const count =
      postCountType === 'xml'
        ? jsonifyPosts(data).count
        : this.getJsonPostCount(postCountType, data)
    if (
      typeof count !== 'number' ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      throw new BooruError(`Invalid post count from ${this.site.domain}`)
    }
    return count
  }

  private getJsonPostCount(
    postCountType: Exclude<Site['postCountType'], 'xml'>,
    data: string,
  ): number | undefined {
    const result = tryParseJSON(data) as {
      counts?: { posts?: number }
      total?: number
      count?: number
    }
    const message = apiError(result)
    if (message) throw new BooruError(message)

    if (postCountType === 'json') return result?.counts?.posts
    if (postCountType === 'e621') return result?.count
    return result?.total
  }

  /**
   * Generates a URL to search the booru with, mostly for debugging purposes
   * @param opt
   * @param {string[]} [opt.tags] The tags to search for
   * @param {number} [opt.limit] The limit of results to return
   * @param {number} [opt.page] The page of results to return
   * @returns A URL to search the booru
   */
  getSearchUrl({
    tags = [],
    limit = 100,
    page = 1,
  }: Partial<SearchUrlParams> = {}): string {
    return searchURI(this.site, tags, limit, page, this.credentials)
  }

  /**
   * Generates a URL to search the booru with, mostly for debugging purposes
   * @param opt
   * @param {string[]} [opt.tags] The tags to search for
   * @param {number} [opt.limit] The limit of results to return
   * @param {number} [opt.page] The page of results to return
   * @returns A URL to search the booru
   */
  getPostCountUrl({
    tags = [],
    limit = 1,
  }: Partial<SearchUrlParams> = {}): string {
    if (!this.site.api.postCount) {
      throw new BooruError(
        `This booru does not support post counts: ${this.site.domain}`,
      )
    }
    return postCountURI(this.site, tags, limit, this.credentials)
  }

  /**
   * Generates a URL to get a list of tags from the booru
   * @param opt
   * @param {number} [opt.limit] The limit of tags to return
   * @param {number} [opt.page] The page of tags to return
   * @returns {string} A URL to get the tags list
   */
  getTagListUrl({
    limit = 100,
    page = 1,
  }: Partial<TagsURLParams> = {}): string {
    if (!this.site.api.tagList) {
      throw new BooruError(
        `This booru does not support tag listing: ${this.site.domain}`,
      )
    }
    return tagListURI(this.site, limit, page, this.credentials)
  }

  /**
   * Parse the response from the booru
   *
   * @protected
   * @param {Object} result The response of the booru
   * @param {InternalSearchParameters} searchArgs The arguments used for the search
   * @return {SearchResults} The results of this search
   */
  protected parseSearchResult(
    result: any,
    {
      fakeLimit,
      tags,
      limit,
      random,
      page,
      showUnavailable,
    }: InternalSearchParameters,
  ): SearchResults {
    const message = apiError(result)
    if (message) throw new BooruError(message)

    const items = result?.['@attributes']
      ? result.post
      : (result?.posts ?? result?.images ?? result)
    const rows = Array.isArray(items) ? items : items ? [items] : []
    let posts: Post[] = (fakeLimit ? shuffle(rows) : rows)
      .slice(0, limit)
      .map((v: any) => new Post(v, this))
    const options = { limit, random, page, showUnavailable }

    if (tags === undefined) {
      tags = []
    }

    if (!showUnavailable) {
      posts = posts.filter((p) => p.available)
    }

    return new SearchResults(posts, tags, options, this)
  }

  /**
   * Parse the response from the booru for a tag list
   *
   * @param result
   * @param param1
   * @returns
   */
  protected parseTagListResult(
    result: any,
    { limit = 100, page = 1 }: Partial<TagsURLParams> = {},
  ): TagListResults {
    const message = apiError(result)
    if (message) throw new BooruError(message)

    const items =
      result?.tag ?? result?.tags ?? (result?.['@attributes'] ? [] : result)
    const rows = Array.isArray(items) ? items : items ? [items] : []
    const tags = rows
      .filter((row) => typeof row?.name === 'string' && row.name.trim())
      .map((row) => new Tag(row, this))
    return new TagListResults(tags, { limit, page }, this)
  }
}

export default Booru
