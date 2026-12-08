/**
 * @packageDocumentation
 * @module Boorus
 */

import type InternalSearchParameters from '../structures/InternalSearchParameters'
import type TagListResults from '../structures/TagListResults'
import Booru from './Booru'

type QueryParam = [name: string, value: string]

// Derpibooru uses form-encoded queries and its endpoint can supply repeated keys.
function parseQuery(query: string): QueryParam[] {
  return query
    .replace(/^\?/, '')
    .split('&')
    .filter(Boolean)
    .map((part) => {
      const [name, ...value] = part.replace(/\+/g, ' ').split('=')
      return [decodeURIComponent(name), decodeURIComponent(value.join('='))]
    })
}

function encodeQueryPart(value: string): string {
  return encodeURIComponent(value)
    .replace(/%20/g, '+')
    .replace(
      /[!'()~]/g,
      (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    )
}

function updateQuery(
  uri: string,
  update: (params: QueryParam[]) => QueryParam[],
): string {
  const [path, ...query] = uri.split('?')
  const params = update(parseQuery(query.join('?')))
  const encoded = params
    .map(
      ([name, value]) => `${encodeQueryPart(name)}=${encodeQueryPart(value)}`,
    )
    .join('&')
  return `${path}?${encoded}`
}

function setParam(
  params: QueryParam[],
  name: string,
  value: string,
): QueryParam[] {
  const first = params.findIndex(([key]) => key === name)
  if (first === -1) return [...params, [name, value]]

  const result = params.filter(([key], i) => key !== name || i === first)
  result[first] = [name, value]
  return result
}

/**
 * A class designed for Derpibooru
 * >:(
 * @private
 * @extends Booru
 * @inheritDoc
 */
export default class Derpibooru extends Booru {
  protected override normalizeTags(tags: string | string[]): string[] {
    const normalized = super.normalizeTags(tags)
    return normalized.length ? normalized : ['*']
  }

  protected override doSearchRequest(
    tags: string[],
    { uri, limit = 1, random = false, page = 0 }: InternalSearchParameters = {},
  ): Promise<unknown> {
    if (uri) return super.doSearchRequest(tags, { uri })

    let url = this.getSearchUrl({ tags, limit, page })
    const randomQuery = this.site.random
    if (random && typeof randomQuery === 'string') {
      url = updateQuery(url, (params) =>
        parseQuery(randomQuery).reduce(
          (updated, [name, value]) => setParam(updated, name, value),
          params,
        ),
      )
    }
    return super.doSearchRequest(tags, { uri: url })
  }

  /** @inheritDoc */
  public override getSearchUrl({
    page = 0,
    ...options
  }: Parameters<Booru['getSearchUrl']>[0] = {}): string {
    return this.apiUrl(super.getSearchUrl({ ...options, page: page + 1 }))
  }

  /** @inheritDoc */
  public override getPostCountUrl(
    options: Parameters<Booru['getPostCountUrl']>[0] = {},
  ): string {
    return this.apiUrl(super.getPostCountUrl(options))
  }

  /** @inheritDoc */
  public override tagList({
    page = 0,
    ...options
  }: Parameters<Booru['tagList']>[0] = {}): Promise<TagListResults> {
    return super.tagList({ ...options, page })
  }

  /** @inheritDoc */
  public override getTagListUrl({
    page = 0,
    ...options
  }: Parameters<Booru['getTagListUrl']>[0] = {}): string {
    return this.apiUrl(super.getTagListUrl({ ...options, page: page + 1 }))
  }

  private apiUrl(uri: string): string {
    return updateQuery(uri, (query) => {
      const params = query.find(([name]) => name === 'q')?.[1]
        ? query
        : setParam(query, 'q', '*')
      const limit = params.find(([name]) => name === 'limit')?.[1]
      if (
        limit !== undefined &&
        !params.some(([name]) => name === 'per_page')
      ) {
        params.push(['per_page', limit])
      }

      const token = params.find(([name]) => name === 'token')?.[1]
      if (token && !params.some(([name]) => name === 'key')) {
        params.push(['key', token])
      }
      return params.filter(([name]) => name !== 'limit' && name !== 'token')
    })
  }
}
