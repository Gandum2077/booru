import assert from 'node:assert/strict'
import { it } from 'node:test'
import { createContext, runInContext } from 'node:vm'

interface MockRequest {
  url: string
  header: Record<string, string>
  handler(result: unknown): void
}

it('runs the standalone bundle with JSBox APIs and no Node or browser globals', async () => {
  const { buildJSBox } = await import('../scripts/build-jsbox.mjs')
  const { outputFiles } = await buildJSBox({ write: false })
  const bundle = outputFiles?.[0]
  assert.ok(bundle)

  const requests: MockRequest[] = []
  const samplePost = { id: 1, file_url: 'https://example.test/cat.jpg' }
  const cookie = 'session=fixture; preference="compact"'
  const tagCookie = 'session=tag-fixture'
  const responses = [
    { body: JSON.stringify({ images: [samplePost] }) },
    { body: JSON.stringify({ images: [samplePost] }) },
    { body: JSON.stringify({ images: [{ ...samplePost, id: 2 }] }) },
    {
      body: '<posts count="1"><post id="3" file_url="https://example.test/cat.jpg"/></posts>',
    },
    { body: '<tags><tag id="1" name="cat"/></tags>' },
    { body: '<tags><tag id="2" name="dog"/></tags>' },
    { body: '<posts count="42"/>' },
    { status: 403, headers: { 'Cf-Mitigated': 'challenge' }, body: '<html/>' },
  ]
  const module = { exports: {} }
  const context = createContext({
    module,
    $http: {
      get(request: MockRequest) {
        requests.push(request)
        const response = responses.shift()
        assert.ok(response)
        request.handler({
          response: {
            statusCode: response.status ?? 200,
            headers: response.headers,
          },
          rawData: { string: response.body },
        })
      },
    },
  })
  runInContext('Error.captureStackTrace = undefined', context)
  runInContext(bundle.text, context)
  const { forSite, search, tagList, postCount } =
    module.exports as typeof import('../src/index')

  const results = await search('derpi', ['safe', 'cat'], {
    random: true,
    credentials: { token: 'dummy+&' },
    cookie,
  })
  assert.equal(results.first.id, '1')
  assert.equal((await search('derpi', ['safe', 'cat'])).first.id, '1')
  assert.equal((await results.nextPage()).first.id, '2')
  const board = forSite('sb', undefined, { cookie })
  assert.equal((await board.search('cat')).first.id, '3')
  const tags = await tagList('sb', { cookie: tagCookie })
  assert.equal(tags.first.name, 'cat')
  assert.equal((await tags.nextPage()).first.name, 'dog')
  assert.equal(await postCount('sb', 'cat', { cookie }), 42)
  await assert.rejects(search('db', 'cat'), {
    name: 'BooruError',
    message: /Cloudflare browser challenge \(HTTP 403\)/,
  })
  assert.throws(
    () =>
      forSite('db', undefined, {
        cookie: 'session=fixture; cf_clearance=fixture',
      }),
    {
      name: 'BooruError',
      message: /Cloudflare challenge cookies are unsupported/,
    },
  )
  assert.throws(
    () =>
      forSite('db', undefined, { cookie: 'session=fixture\r\nInvalid: extra' }),
    { name: 'BooruError', message: /Invalid Cookie header/ },
  )

  const pages = [requests[0], requests[2]].map((request) => {
    const params = new URL(request.url).searchParams
    assert.equal(params.get('sf'), 'random')
    assert.equal(params.get('key'), 'dummy+&')
    assert.equal(params.get('q'), 'safe,cat')
    return params.get('page')
  })
  assert.deepEqual(pages, ['1', '2'])
  assert.match(requests[0].header['User-Agent'], /^booru\//)
  assert.deepEqual(
    requests.map(({ header }) => header.Cookie),
    [
      cookie,
      undefined,
      cookie,
      cookie,
      tagCookie,
      tagCookie,
      cookie,
      undefined,
    ],
  )
})
