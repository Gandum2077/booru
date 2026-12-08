import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCookieProbe } from '../jsbox-test/cookie-probe.mjs'

const originA = 'https://probe-a.example.test'
const originB = 'https://probe-b.example.test:8443'
const downgradeOrigin = 'http://probe-a.example.test'
const root = '/booru-cookie-probe/v1'
const id = 'booru-synthetic-probe-123'
const cookie = `booru_probe=${id}`

function requests(
  options: Parameters<typeof createCookieProbe>[0] = {
    originA,
    originB,
    downgradeOrigin,
  },
) {
  const handler = createCookieProbe(options)
  return (url: string, cookie?: string) => {
    const target = new URL(url, originA)
    let status: number | undefined
    let headers: Record<string, string> = {}
    let body: string | undefined
    handler(
      {
        method: 'GET',
        url: `${target.pathname}${target.search}`,
        headers: {
          host: target.host,
          'x-forwarded-proto': target.protocol.slice(0, -1),
          cookie,
        },
      },
      {
        writeHead(code: number, outgoing: Record<string, string>) {
          status = code
          headers = outgoing
        },
        end(data?: string) {
          body = data
        },
      },
    )
    return { status, headers, body: body ? JSON.parse(body) : undefined }
  }
}

function observed(origin: string, matched: boolean, present = matched) {
  return { origin, hasProbeCookie: present, cookieReceived: matched }
}

describe('JSBox Cookie probe service', () => {
  it('records direct requests on both origins and reports stale markers without values', () => {
    const request = requests()
    const control = `${root}/booru-synthetic-control-456/direct`
    assert.deepEqual(request(`${originB}${root}/health`).body, {
      ok: true,
      origin: originB,
    })
    assert.equal(request(`${originB}${root}/${id}/direct`, cookie).status, 200)
    assert.equal(request(control, `unrelated=synthetic; ${cookie}`).status, 200)
    assert.deepEqual(request(`${root}/${id}/direct/report`).body, {
      scenario: 'direct',
      redirectStatus: null,
      initial: observed(originB, true),
      intermediate: null,
      final: observed(originB, true),
    })
    assert.deepEqual(request(`${control}/report`).body, {
      scenario: 'direct',
      redirectStatus: null,
      initial: observed(originA, false, true),
      intermediate: null,
      final: observed(originA, false, true),
    })
  })

  it('records the start and destination for each redirect scenario', () => {
    const request = requests()
    for (const [scenario, origin, status] of [
      ['same', originA, 301],
      ['cross', originB, 303],
      ['downgrade', downgradeOrigin, 307],
    ] as const) {
      const path = `${root}/${id}/${scenario}`
      const start = request(`${path}?status=${status}`, cookie)
      const location = `${origin}${path}/finish`
      assert.equal(start.status, status)
      assert.equal(start.headers.Location, location)
      assert.equal(start.headers['Cache-Control'], 'no-store')
      assert.deepEqual(request(`${path}/report`).body, {
        scenario,
        redirectStatus: status,
        initial: observed(originA, true),
        intermediate: null,
        final: null,
      })
      assert.equal(
        request(location, scenario === 'same' ? cookie : '').status,
        200,
      )
      assert.deepEqual(
        request(`${path}/report`).body.final,
        observed(origin, scenario === 'same'),
      )
    }
  })

  it('records both redirect hops in the return scenario', () => {
    const request = requests()
    const path = `${root}/${id}/return`
    const start = request(`${path}?status=308`, cookie)
    const middle = `${originB}${path}/intermediate`
    const final = `${originA}${path}/finish`
    assert.equal(start.status, 308)
    assert.equal(start.headers.Location, middle)
    assert.equal(request(final).status, 404)
    const redirect = request(middle)
    assert.equal(redirect.status, 308)
    assert.equal(redirect.headers.Location, final)
    assert.equal(request(final).status, 200)
    assert.deepEqual(request(`${path}/report`).body, {
      scenario: 'return',
      redirectStatus: 308,
      initial: observed(originA, true),
      intermediate: observed(originB, false),
      final: observed(originA, false),
    })
  })

  it('rejects unconfigured origins and arbitrary redirect parameters', () => {
    const request = requests({ originA, originB })
    const path = `${root}/${id}/cross`
    assert.equal(request(`https://unknown.example.test${path}`).status, 404)
    assert.equal(request(`${root}/${id}/downgrade`).status, 404)
    assert.equal(request(`${path}?status=304`).status, 400)
    assert.equal(
      request(`${path}?status=302&to=https://unknown.example.test`).status,
      400,
    )
    assert.equal(request(path, cookie).status, 302)
    assert.equal(request(path).status, 409)
    assert.equal(request(`${originA}${path}/finish`).status, 404)
    assert.throws(() => createCookieProbe({ originA, originB: originA }))
    assert.throws(() =>
      createCookieProbe({ originA, originB: `${originB}/path` }),
    )
    assert.throws(() =>
      createCookieProbe({ originA, originB, downgradeOrigin: originB }),
    )
  })
})
