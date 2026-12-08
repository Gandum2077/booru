import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import type { HttpHeaders } from '../src/runtime/HttpTransport'
import { deprecate, transport } from '../src/runtime/jsbox'

const origin = 'https://example.test'
const url = `${origin}/posts`

interface GetOptions {
  url: string
  header: HttpHeaders
  handler(response: unknown): void
}

function mockGet(t: TestContext, get: (options: GetOptions) => void): void {
  const original = Object.getOwnPropertyDescriptor(globalThis, '$http')
  Object.defineProperty(globalThis, '$http', {
    configurable: true,
    value: { get },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, '$http', original)
    else Reflect.deleteProperty(globalThis, '$http')
  })
}

describe('JSBox HTTP transport', () => {
  it('loads without the JSBox host', async () => {
    await assert.rejects(transport.get(url, {}), /\$http\.get is unavailable/)
  })

  it('forwards request headers including Cookie and preserves raw text', async (t) => {
    assert.equal(transport.supportsCookies(), true)
    const headers = {
      Accept: 'application/json',
      Cookie: 'session=fixture',
      'User-Agent': 'booru/test',
    }
    mockGet(t, (options) => {
      assert.equal(options.url, url)
      assert.deepEqual(options.header, headers)
      options.handler({
        response: {
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
        },
        data: 'an API message',
        rawData: { string: ' "an API message"\n' },
      })
    })

    const response = await transport.get(url, headers, origin)
    assert.equal(response.status, 200)
    assert.equal(response.header('CONTENT-TYPE'), 'application/json')
    assert.equal(response.header('unknown'), undefined)
    assert.equal(response.body, ' "an API message"\n')
  })

  it('rejects a Cookie request whose initial origin does not match', async (t) => {
    mockGet(t, () => assert.fail('A mismatched URL must never reach $http.get'))
    for (const differentOrigin of [
      'https://example.test.invalid/posts',
      'https://example.test:444/posts',
      'http://example.test/posts',
    ]) {
      await assert.rejects(
        transport.get(differentOrigin, { Cookie: 'session=fixture' }, origin),
        /Cookie request origin must match the configured site/,
      )
    }
  })

  it('returns HTTP errors with their status, headers and raw body', async (t) => {
    mockGet(t, ({ handler }) =>
      handler({
        response: { statusCode: 503, headers: { 'Cf-Mitigated': 'challenge' } },
        rawData: { string: '<html>Example response</html>' },
        error: { localizedDescription: 'Request failed' },
      }),
    )

    const response = await transport.get(url, {})
    assert.equal(response.status, 503)
    assert.equal(response.header('cf-mitigated'), 'challenge')
    assert.equal(response.body, '<html>Example response</html>')
  })

  it('preserves explicit empty bodies and HTTP errors without a body', async (t) => {
    const results = [
      { response: { statusCode: 200 }, rawData: { string: '' } },
      { response: { statusCode: 200, expectedContentLength: 0 } },
      { response: { statusCode: 204 } },
      {
        response: { statusCode: 404 },
        error: { localizedDescription: 'Request failed' },
      },
    ]
    mockGet(t, ({ handler }) => handler(results.shift()))

    for (const status of [200, 200, 204, 404]) {
      const response = await transport.get(url, {})
      assert.equal(response.status, status)
      assert.equal(response.body, '')
    }
  })

  it('rejects transport failures and successful responses missing raw data', async (t) => {
    const results = [
      { error: { localizedDescription: 'Connection lost' } },
      null,
      { response: { statusCode: 200 }, data: '{"already":"parsed"}' },
    ]
    mockGet(t, ({ handler }) => handler(results.shift()))

    await assert.rejects(transport.get(url, {}), /Connection lost/)
    await assert.rejects(transport.get(url, {}), /returned no response/)
    await assert.rejects(
      transport.get(url, {}),
      /HTTP 200 response has no raw body/,
    )
  })
})

describe('JSBox deprecation warnings', () => {
  it('warns once per wrapper and invokes the callback every time', (t) => {
    const warn = t.mock.method(console, 'warn', () => {})
    const callback = t.mock.fn()
    const wrapped = deprecate(callback, 'Use the current API')

    wrapped()
    wrapped()

    assert.equal(warn.mock.callCount(), 1)
    assert.deepEqual(warn.mock.calls[0].arguments, ['Use the current API'])
    assert.equal(callback.mock.callCount(), 2)
  })
})
