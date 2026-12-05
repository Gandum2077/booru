import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from 'undici'
import { BooruError, forSite, postCount, search, tagList } from '../src/index'

const domain = 'https://danbooru.donmai.us'
const testCookie = 'session=dummy; preference="compact"'
const posts = [{ id: 1, file_url: 'https://example.test/cat.jpg' }]
const tags = [{ id: 1, name: 'cat' }]

describe('Custom cookies', () => {
  const defaultDispatcher = getGlobalDispatcher()
  let mockAgent: MockAgent

  beforeEach(() => {
    mockAgent = new MockAgent({ enableCallHistory: true })
    mockAgent.disableNetConnect()
    setGlobalDispatcher(mockAgent)
  })

  afterEach(async () => {
    setGlobalDispatcher(defaultDispatcher)
    await mockAgent.close()
  })

  it('sends a Cookie header on search, tag listing, and post count requests', async () => {
    const client = mockAgent.get(domain)
    const headers = { cookie: testCookie }
    const credentials = { login: 'dummy-user' }
    const options = { page: 1, cookie: testCookie, credentials }

    client
      .intercept({
        path: '/posts.json?tags=cat&limit=1&page=1&login=dummy-user',
        headers,
      })
      .reply(200, posts)
    client
      .intercept({
        path: '/tags.json?limit=1&page=1&login=dummy-user',
        headers,
      })
      .reply(200, tags)
    client
      .intercept({
        path: '/counts/posts.json?tags=cat&limit=1&login=dummy-user',
        headers,
      })
      .reply(200, { counts: { posts: 1 } })

    assert.equal((await search('db', 'cat', options)).first.id, '1')
    assert.equal((await tagList('db', options)).first.name, 'cat')
    assert.equal(await postCount('db', 'cat', options), 1)
    mockAgent.assertNoPendingInterceptors()
  })

  it('keeps each result page associated with the original cookies', async () => {
    const client = mockAgent.get(domain)
    client
      .intercept({
        path: '/posts.json?tags=cat&limit=1&page=1',
        headers: { cookie: testCookie },
      })
      .reply(200, posts)
    client
      .intercept({
        path: '/posts.json?tags=cat&limit=1&page=1',
        headers: (headers) => headers.cookie === undefined,
      })
      .reply(200, posts)
    client
      .intercept({
        path: '/posts.json?tags=cat&limit=1&page=2',
        headers: { cookie: testCookie },
      })
      .reply(200, posts)
    client
      .intercept({
        path: '/tags.json?limit=1&page=1',
        headers: { cookie: 'session=another-dummy' },
      })
      .reply(200, tags)
    client
      .intercept({
        path: '/tags.json?limit=1&page=2',
        headers: { cookie: 'session=another-dummy' },
      })
      .reply(200, tags)

    const board = forSite('db', undefined, { cookie: 'session=another-dummy' })
    const [results, tagResults] = await Promise.all([
      search('db', 'cat', { page: 1, cookie: testCookie }),
      board.tagList({ limit: 1 }),
      search('db', 'cat', { page: 1 }),
    ])

    assert.equal((await results.nextPage()).page, 2)
    assert.equal((await tagResults.nextPage()).page, 2)
    mockAgent.assertNoPendingInterceptors()
  })

  it('preserves cookies on same-origin redirects and strips them across origins', async () => {
    const client = mockAgent.get(domain)
    const headers = { cookie: testCookie }
    client
      .intercept({ path: '/posts.json?tags=cat&limit=1&page=1', headers })
      .reply(302, '', { headers: { location: '/redirected' } })
    client.intercept({ path: '/redirected', headers }).reply(302, '', {
      headers: { location: 'https://example.test/redirected' },
    })
    mockAgent
      .get('https://example.test')
      .intercept({
        path: '/redirected',
        headers: (headers) => headers.cookie === undefined,
      })
      .reply(200, posts)

    const result = await search('db', 'cat', { page: 1, cookie: testCookie })

    assert.equal(result.first.id, '1')
    mockAgent.assertNoPendingInterceptors()
  })

  it('rejects challenge cookies and malformed headers before making requests', async () => {
    for (const cookie of [
      'session=dummy; cf_clearance=dummy',
      '__cf_bm=dummy',
      'cf_chl_example=dummy',
      '__cf_chl_example=dummy',
      'session=dummy,cf_clearance=dummy',
      'session=dummy\r\nX-Injected: dummy',
    ]) {
      await assert.rejects(
        async () => search('db', 'cat', { cookie }),
        BooruError,
      )
    }
    assert.equal(mockAgent.getCallHistory()?.calls().length, 0)
  })
})
