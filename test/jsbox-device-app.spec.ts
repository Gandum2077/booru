import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { it } from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { createCookieProbe } from '../jsbox-test/cookie-probe.mjs'

const originA = 'https://probe-a.example.test'
const originB = 'https://probe-b.example.test:8443'
const downgradeOrigin = 'http://probe-a.example.test'

interface MockRequest {
  url: string
  header: Record<string, string>
  handler(result: object): void
}

function loadDeviceScript<Exports>(
  script: string,
  get: (request: MockRequest) => void,
  imports: Record<string, unknown>,
) {
  const module = { exports: {} }
  const context = createContext({
    module,
    $http: { get },
    require(path: string) {
      assert.ok(
        Object.hasOwn(imports, path),
        `Unexpected device import ${path}`,
      )
      return imports[path]
    },
  })
  runInContext(readFileSync(`jsbox-test/scripts/${script}.js`, 'utf8'), context)
  return module.exports as Exports
}

function loadCookieChecks(
  get: (request: MockRequest) => void,
  imports: Record<string, unknown> = {},
) {
  return loadDeviceScript<typeof import('../jsbox-test/scripts/cookies')>(
    'cookies',
    get,
    imports,
  )
}

function probeTransport(options: { leak?: boolean; stop?: boolean } = {}) {
  const handle = createCookieProbe({ originA, originB, downgradeOrigin })
  return ({ url, header, handler }: MockRequest) => {
    let target = new URL(url)
    let cookie: string | undefined = header.Cookie
    for (let hop = 0; hop < 3; hop++) {
      let statusCode = 0
      let headers: Record<string, string> = {}
      let body = ''
      handle(
        {
          method: 'GET',
          url: target.pathname + target.search,
          headers: {
            host: target.host,
            'x-forwarded-proto': target.protocol.slice(0, -1),
            cookie,
          },
        },
        {
          writeHead(status: number, responseHeaders: Record<string, string>) {
            statusCode = status
            headers = responseHeaders
          },
          end(value = '') {
            body = value
          },
        },
      )
      if (!headers.Location) {
        return handler({ response: { statusCode }, rawData: { string: body } })
      }
      const next = new URL(headers.Location)
      if (next.origin !== target.origin) {
        if (options.stop) return handler({ error: { code: -1022 } })
        if (!options.leak) cookie = undefined
      }
      target = next
    }
    assert.fail('Unexpected probe redirect loop')
  }
}

it('runs the Safari-compatible cookie checks against the actual probe handler', async () => {
  const { makeCookieChecks, probeConfig } = loadCookieChecks(probeTransport())
  const config = probeConfig(`${originA}/`, originB, downgradeOrigin)
  const checks = makeCookieChecks(config).slice(1)
  assert.equal(checks.length, 16)
  for (const check of checks) assert.equal(typeof (await check.run()), 'string')
})

it('marks an unobserved landing as inconclusive and an observed leaked marker as failed', async () => {
  for (const options of [{ stop: true }, { leak: true }]) {
    const { makeCookieChecks, probeConfig } = loadCookieChecks(
      probeTransport(options),
    )
    const checks = makeCookieChecks(probeConfig(originA, originB, ''))
    for (const direct of checks.slice(1, 5)) {
      assert.equal(typeof (await direct.run()), 'string')
    }
    const cross = checks.find((check) => check.title === '跨源 A → B · 302')
    assert.ok(cross)
    if (options.stop) {
      const result = await cross.run()
      assert.equal(result.state, 'blocked')
      assert.match(result.detail, /落点 未抵达/)
    } else {
      await assert.rejects(async () => cross.run(), /落点 收到本次标记/)
    }
  }
})

it('requires two HTTPS origins and makes unconfigured checks inconclusive without networking', async () => {
  const { makeCookieChecks, probeConfig } = loadCookieChecks(() => {
    assert.fail('Unexpected probe request')
  })
  assert.equal(probeConfig('', '', ''), null)
  assert.throws(() => probeConfig(originA, originA, ''), /不同的 HTTPS 源/)
  assert.throws(() => probeConfig(originA, downgradeOrigin, ''), /HTTPS/)
  assert.throws(() => probeConfig(`${originA}/path`, originB, ''), /HTTPS/)
  for (const check of makeCookieChecks(null).slice(1)) {
    assert.equal((await check.run()).state, 'blocked')
  }
})

it('validates the library Cookie option in both device test groups without sending requests', async () => {
  const { buildJSBox } = await import('../scripts/build-jsbox.mjs')
  const { outputFiles } = await buildJSBox({ write: false })
  const bundle = outputFiles?.[0]
  assert.ok(bundle)

  const get = () =>
    assert.fail('Unexpected network request from offline checks')
  const module = { exports: {} }
  runInContext(bundle.text, createContext({ module, $http: { get } }))
  const imports = { './booru': module.exports }
  const cookies = loadCookieChecks(get, imports)
  const features = loadDeviceScript<
    typeof import('../jsbox-test/scripts/features')
  >('features', get, { ...imports, './cookies': cookies })

  assert.match(await cookies.makeCookieChecks(null)[0].run(), /4 种无效配置/)
  const featuresCheck = features.featureChecks.find(
    (check) => check.title === '参数错误、站点限制与 Cookie',
  )
  assert.ok(featuresCheck)
  assert.match(await featuresCheck.run(), /Cookie 校验/)
})
