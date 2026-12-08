import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from 'undici'
import { forSite, postCount, search, tagList } from '../src/index'

const domain = 'https://derpibooru.org'
const imageSearch = '/api/v1/json/search/images'
const tagSearch = '/api/v1/json/search/tags'

function withQuery(path: string, query: Record<string, string>) {
  return (request: string): boolean => {
    const url = new URL(request, domain)
    return (
      url.pathname === path &&
      url.searchParams.size === Object.keys(query).length &&
      isDeepStrictEqual(Object.fromEntries(url.searchParams), query)
    )
  }
}

describe('Derpibooru pagination and query parameters', () => {
  const defaultDispatcher = getGlobalDispatcher()
  let mockAgent: MockAgent

  beforeEach(() => {
    mockAgent = new MockAgent()
    mockAgent.disableNetConnect()
    setGlobalDispatcher(mockAgent)
  })

  afterEach(async () => {
    setGlobalDispatcher(defaultDispatcher)
    await mockAgent.close()
  })

  it('requests consecutive upstream pages with random sorting', async () => {
    const client = mockAgent.get(domain)
    const query = { q: 'safe,cat', sf: 'random', per_page: '2' }
    client
      .intercept({ path: withQuery(imageSearch, { ...query, page: '1' }) })
      .reply(200, { images: [{ id: 1, tags: ['safe', 'cat'] }] })
    client
      .intercept({ path: withQuery(imageSearch, { ...query, page: '2' }) })
      .reply(200, { images: [{ id: 2, tags: ['safe', 'cat'] }] })

    const first = await search('derpi', ['safe', 'cat'], {
      credentials: { sf: 'score' },
      random: true,
      limit: 2,
      showUnavailable: true,
    })
    const second = await first.nextPage()

    assert.equal(first.page, 0)
    assert.equal(first.first.id, '1')
    assert.equal(first.first.available, false)
    assert.equal(second.page, 1)
    assert.equal(second.first.id, '2')
    mockAgent.assertNoPendingInterceptors()
  })

  it('keeps repeated parameters and the original form encoding in URL helpers', () => {
    const board = forSite('derpi', {
      q: 'a +&=!~()',
      per_page: '7',
      key: '',
      token: 'ignored',
    })

    assert.equal(
      board.getTagListUrl({ limit: 2 }),
      `${domain}${tagSearch}?q=*&page=1&q=a+%2B%26%3D%21%7E%28%29&per_page=7&key=`,
    )
  })

  it('sends a properly encoded API key and defaults empty image queries to a wildcard', async () => {
    const client = mockAgent.get(domain)
    const query = { q: '*', key: 'dummy+&', per_page: '1' }
    client
      .intercept({ path: withQuery(imageSearch, { ...query, page: '1' }) })
      .reply(200, { images: [{ id: 1, tags: ['safe'] }] })
    client
      .intercept({ path: withQuery(imageSearch, query) })
      .reply(200, { total: 37 })

    const board = forSite('derpi', { token: 'dummy+&' })

    assert.equal((await board.search([])).length, 0)
    assert.equal(
      await postCount('derpi', [], {
        credentials: { key: 'dummy+&', token: 'ignored' },
      }),
      37,
    )
    mockAgent.assertNoPendingInterceptors()
  })

  it('lists tags and requests the next upstream page', async () => {
    const client = mockAgent.get(domain)
    const query = { q: '*', per_page: '1' }
    client
      .intercept({ path: withQuery(tagSearch, { ...query, page: '1' }) })
      .reply(200, { tags: [{ id: 1, name: 'pony', images: 100 }] })
    client
      .intercept({ path: withQuery(tagSearch, { ...query, page: '2' }) })
      .reply(200, { tags: [{ id: 2, name: 'cat', images: 42 }] })

    const first = await tagList('derpi', { limit: 1 })
    const second = await first.nextPage()

    assert.equal(first.page, 0)
    assert.equal(first.first.name, 'pony')
    assert.equal(first.first.count, 100)
    assert.equal(second.page, 1)
    assert.equal(second.first.name, 'cat')
    mockAgent.assertNoPendingInterceptors()
  })
})
