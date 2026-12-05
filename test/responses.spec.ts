import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from 'undici'
import { BooruError, forSite, postCount, search, tagList } from '../src/index'

describe('Upstream API responses', () => {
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

  it('reads Gelbooru tags from the JSON wrapper and omits blank names', async () => {
    const pool = mockAgent.get('https://gelbooru.com')
    const path = '/index.php?page=dapi&s=tag&q=index&json=1&limit=2&pid='
    pool.intercept({ path: `${path}0` }).reply(200, {
      '@attributes': { count: 3 },
      tag: [
        { id: 1, name: '' },
        { id: 2, name: 'cat' },
      ],
    })
    pool.intercept({ path: `${path}1` }).reply(200, {
      '@attributes': { count: 3 },
      tag: { id: 3, name: 'dog' },
    })

    const tags = await tagList('gelbooru', { limit: 2 })
    assert.deepEqual(
      tags.tags.map((tag) => tag.name),
      ['cat'],
    )
    assert.equal((await tags.nextPage()).first.name, 'dog')
  })

  it('reports a Rule34 authentication message before parsing successful-looking results', async () => {
    const pool = mockAgent.get('https://api.rule34.xxx')
    const message = 'Missing authentication'
    const prefix = '/index.php?page=dapi&'
    pool
      .intercept({
        path: `${prefix}s=post&q=index&json=1&tags=cat&limit=1&pid=0`,
      })
      .reply(200, JSON.stringify(message))
    pool
      .intercept({
        path: `${prefix}s=post&q=index&json=1&tags=cat&limit=100&pid=0`,
      })
      .reply(200, JSON.stringify(message))
    pool
      .intercept({ path: `${prefix}s=tag&q=index&json=1&limit=1&pid=0` })
      .reply(200, JSON.stringify(message))

    const error = { name: 'BooruError', message }
    await assert.rejects(search('rule34', 'cat'), error)
    await assert.rejects(search('rule34', 'cat', { random: true }), error)
    await assert.rejects(tagList('rule34'), error)
  })

  it('reports challenge and API offline responses without JSON parsing errors', async () => {
    mockAgent
      .get('https://e926.net')
      .intercept({ path: '/posts.json?tags=cat+rating%3As&limit=1&page=1' })
      .reply(403, '<!doctype html><title>Just a moment</title>', {
        headers: { 'cf-mitigated': 'challenge' },
      })
    mockAgent
      .get('https://realbooru.com')
      .intercept({
        path: '/index.php?page=dapi&s=post&q=index&json=1&tags=cat&limit=1&pid=0',
      })
      .reply(
        200,
        '<?xml version="1.0"?><response success="false">API offline</response>',
      )

    await assert.rejects(search('e926', 'cat'), {
      name: 'BooruError',
      message: /Cloudflare browser challenge \(HTTP 403\)/,
    })
    await assert.rejects(search('realbooru', 'cat'), {
      name: 'BooruError',
      message: /API offline/,
    })
  })

  it('reads count endpoints for e621 and TBIB and rejects unsupported counts', async () => {
    mockAgent
      .get('https://e621.net')
      .intercept({ path: '/posts/count.json?tags=cat+rating%3As&limit=1' })
      .reply(200, { count: 0, capped: false })
    mockAgent
      .get('https://tbib.org')
      .intercept({
        path: '/index.php?page=dapi&s=post&q=index&tags=cat&limit=1',
      })
      .reply(200, '<posts count="10" offset="0"/>')

    assert.equal(await postCount('e621', ['cat', 'rating:safe']), 0)
    assert.equal(await postCount('tbib', 'cat'), 10)
    await assert.rejects(
      postCount('realbooru', 'cat'),
      /does not support post counts/,
    )
    assert.throws(() => forSite('realbooru').getPostCountUrl(), BooruError)
  })
})
