import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const prefix = '/booru-cookie-probe/v1'
const cacheHeaders = { 'Cache-Control': 'no-store' }
const routePattern =
  /^\/booru-cookie-probe\/v1\/([a-zA-Z0-9_-]{16,64})\/(direct|same|cross|return|downgrade)(?:\/(report|intermediate|finish))?$/
const reportLifetime = 10 * 60 * 1000
const reportLimit = 256

function parseOrigin(value, protocol, option) {
  if (
    typeof value === 'string' &&
    /^https?:\/\/[^/\\?#@\s]+\/?$/i.test(value) &&
    URL.canParse(value)
  ) {
    const url = new URL(value)
    if (url.protocol === `${protocol}:`) return url.origin
  }
  throw new Error(`${option} must be an ${protocol.toUpperCase()} origin`)
}

function json(response, status, body) {
  response.writeHead(status, {
    ...cacheHeaders,
    'Content-Type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(body))
}

function redirect(response, status, location) {
  response.writeHead(status, { ...cacheHeaders, Location: location })
  response.end()
}

function observe(request, origin, id) {
  const marker = 'booru_probe='
  const cookies = (request.headers.cookie ?? '')
    .split(';')
    .map((pair) => pair.trim())
  return {
    origin,
    hasProbeCookie: cookies.some((pair) => pair.startsWith(marker)),
    cookieReceived: cookies.includes(`${marker}${id}`),
  }
}

function redirectStatus(query) {
  if (!query) return 302
  const match = /^\?status=(301|302|303|307|308)$/.exec(query)
  return match ? Number(match[1]) : null
}

function emptyReport(scenario) {
  return {
    scenario,
    redirectStatus: null,
    initial: null,
    intermediate: null,
    final: null,
  }
}

/** @param {{originA: string, originB: string, downgradeOrigin?: string}} config */
export function createCookieProbe({ originA, originB, downgradeOrigin }) {
  const first = parseOrigin(originA, 'https', '--origin-a')
  const second = parseOrigin(originB, 'https', '--origin-b')
  if (first === second) {
    throw new Error('--origin-a and --origin-b must be distinct HTTPS origins')
  }
  const downgrade =
    downgradeOrigin === undefined
      ? undefined
      : parseOrigin(downgradeOrigin, 'http', '--downgrade-origin')
  const allowedOrigins = new Set([first, second])
  if (downgrade) allowedOrigins.add(downgrade)
  const finalOrigins = { same: first, cross: second, return: first, downgrade }
  const reports = new Map()

  return (request, response) => {
    const notFound = () => json(response, 404, { error: 'Unknown probe route' })
    const host = request.headers.host?.toLowerCase()
    const protocol = request.headers['x-forwarded-proto']
    const origin = `${protocol}://${host}`
    if (!allowedOrigins.has(origin)) return notFound()

    if (request.method !== 'GET') {
      return json(response, 405, { error: 'Use GET' })
    }

    const url = request.url ?? ''
    const queryStart = url.indexOf('?')
    const path = queryStart === -1 ? url : url.slice(0, queryStart)
    const query = queryStart === -1 ? '' : url.slice(queryStart)
    if (path === `${prefix}/health` && !query) {
      return json(response, 200, { ok: true, origin })
    }

    const match = routePattern.exec(path)
    if (!match) return notFound()
    const [, id, scenario, step] = match
    if (scenario === 'downgrade' && !downgrade) return notFound()

    const key = `${id}/${scenario}`
    const now = Date.now()
    if (reports.get(key)?.expiresAt <= now) reports.delete(key)
    const recorded = reports.get(key)?.report
    const startPath = `${prefix}/${id}/${scenario}`
    const finalOrigin = finalOrigins[scenario]

    if (step && query) return notFound()
    if (step === 'report') {
      if (origin !== first) return notFound()
      return json(response, 200, recorded ?? emptyReport(scenario))
    }

    if (step === 'intermediate') {
      if (scenario !== 'return' || origin !== second || !recorded) {
        return notFound()
      }
      recorded.intermediate ??= observe(request, origin, id)
      return redirect(
        response,
        recorded.redirectStatus,
        `${first}${startPath}/finish`,
      )
    }

    if (step === 'finish') {
      if (!recorded || origin !== finalOrigin) return notFound()
      if (scenario === 'return' && !recorded.intermediate) return notFound()
      recorded.final ??= observe(request, origin, id)
      return json(response, 200, recorded)
    }

    if (origin !== first && !(scenario === 'direct' && origin === second)) {
      return notFound()
    }
    if (recorded) {
      return json(response, 409, { error: 'Use a fresh probe ID' })
    }

    const status = scenario === 'direct' ? null : redirectStatus(query)
    if (scenario === 'direct' ? query : status === null) {
      return json(response, 400, { error: 'Unsupported redirect status' })
    }

    const initial = observe(request, origin, id)
    const report = { ...emptyReport(scenario), redirectStatus: status, initial }
    if (reports.size >= reportLimit) reports.delete(reports.keys().next().value)
    reports.set(key, { report, expiresAt: now + reportLifetime })

    if (scenario === 'direct') {
      report.final = initial
      return json(response, 200, report)
    }

    const location =
      scenario === 'return'
        ? `${second}${startPath}/intermediate`
        : `${finalOrigin}${startPath}/finish`
    return redirect(response, status, location)
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      'origin-a': { type: 'string' },
      'origin-b': { type: 'string' },
      'downgrade-origin': { type: 'string' },
      port: { type: 'string', default: '8787' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(`Usage: node jsbox-test/cookie-probe.mjs --origin-a HTTPS_ORIGIN --origin-b HTTPS_ORIGIN [--downgrade-origin HTTP_ORIGIN] [--port 8787]

Point proxies for your own origins at 127.0.0.1:PORT. Preserve the incoming Host
and set X-Forwarded-Proto to the external scheme, replacing any client value.
Use only synthetic booru_probe cookies. Reports contain presence booleans and
expire after ten minutes or when the service has recorded 256 newer probes.`)
    return
  }

  const port = Number(values.port)
  if (!/^\d+$/.test(values.port) || port < 1 || port > 65535) {
    throw new Error('--port must be an integer between 1 and 65535')
  }

  const handler = createCookieProbe({
    originA: values['origin-a'],
    originB: values['origin-b'],
    downgradeOrigin: values['downgrade-origin'],
  })
  const host = '127.0.0.1'
  const server = createServer(handler)
  server.on('error', (error) => {
    console.error(error.message)
    process.exitCode = 1
  })
  server.listen(port, host, () => {
    console.log(`Cookie probe listening on http://${host}:${port}`)
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    main()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
