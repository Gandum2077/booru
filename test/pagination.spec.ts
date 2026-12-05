import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from 'undici'
import { forSite, search, tagList } from '../src/index'

describe('Page numbering', () => {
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

  it('starts default search and tag listing on page one and advances to page two', async () => {
    const client = mockAgent.get('https://e621.net')
    for (const page of [1, 2]) {
      client
        .intercept({ path: `/posts.json?tags=rating%3As&limit=1&page=${page}` })
        .reply(200, { posts: [] })
      client
        .intercept({ path: `/tags.json?limit=1&page=${page}` })
        .reply(200, [{ id: page, name: 'cat' }])
    }

    const posts = await search('e621', 'rating:safe')
    const tags = await tagList('e621')
    assert.equal(posts.page, 1)
    assert.equal(tags.page, 1)
    assert.equal((await posts.nextPage()).page, 2)
    assert.equal(posts.options.page, 1)
    assert.equal((await tags.nextPage()).first.id, 2)
    mockAgent.assertNoPendingInterceptors()
  })

  it('keeps the site paging base in URL helpers without shifting explicit pages', () => {
    for (const site of [
      'e621',
      'e926',
      'danbooru',
      'kcom',
      'knet',
      'yande.re',
      'paheal',
    ]) {
      const board = forSite(site)
      for (const [requested, expected] of [
        [0, '1'],
        [1, '1'],
        [2, '2'],
      ] as const) {
        const url = new URL(board.getSearchUrl({ page: requested }))
        assert.equal(url.searchParams.get('page'), expected, site)
      }
    }

    const zeroBased = forSite('safebooru')
    const url = new URL(zeroBased.getTagListUrl({ page: 0 }))
    assert.equal(url.searchParams.get('pid'), '0')
  })

  it('uses the native rating tags without changing other sites or e926 defaults', async () => {
    const e621 = forSite('e621')
    const tags = new URL(
      e621.getSearchUrl({
        tags: ['rating:safe', 'rating:q', 'rating:explicit', 'rating:unknown'],
      }),
    ).searchParams.get('tags')
    assert.equal(tags, 'rating:s rating:q rating:e rating:unknown')

    const gelbooru = forSite('gelbooru')
    const gelbooruUrl = new URL(gelbooru.getSearchUrl({ tags: ['rating:s'] }))
    assert.equal(gelbooruUrl.searchParams.get('tags'), 'rating:general')

    mockAgent
      .get('https://e926.net')
      .intercept({ path: '/posts.json?tags=cat+rating%3As&limit=1&page=1' })
      .reply(200, { posts: [] })

    await forSite('e926').search('cat')
    mockAgent.assertNoPendingInterceptors()
  })
})
