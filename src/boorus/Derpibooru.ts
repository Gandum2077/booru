/**
 * @packageDocumentation
 * @module Boorus
 */

import type InternalSearchParameters from '../structures/InternalSearchParameters'
import type TagListResults from '../structures/TagListResults'
import Booru from './Booru'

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

    const url = new URL(this.getSearchUrl({ tags, limit, page }))
    if (random && typeof this.site.random === 'string') {
      for (const [name, value] of new URLSearchParams(this.site.random)) {
        url.searchParams.set(name, value)
      }
    }
    return super.doSearchRequest(tags, { uri: url.href })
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
    const url = new URL(uri)
    const params = url.searchParams

    if (!params.get('q')) {
      params.set('q', '*')
    }

    const limit = params.get('limit')
    if (limit !== null && !params.has('per_page')) {
      params.set('per_page', limit)
    }
    params.delete('limit')

    const token = params.get('token')
    if (token && !params.has('key')) {
      params.set('key', token)
    }
    params.delete('token')

    return url.href
  }
}
