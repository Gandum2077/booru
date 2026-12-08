const probePath = '/booru-cookie-probe/v1'
const redirectCodes = [301, 302, 303, 307, 308]
let sequence = 0

function normalizeOrigin(value, scheme) {
  const match = /^([a-z]+):\/\/([a-z0-9.-]+)(?::([0-9]{1,5}))?\/?$/i.exec(
    value.trim(),
  )
  if (!match || match[1].toLowerCase() !== scheme) {
    throw new Error(
      `请输入 ${scheme.toUpperCase()} 源地址，只包含主机名和端口。`,
    )
  }
  const host = match[2].toLowerCase()
  if (
    !host
      .split('.')
      .every((part) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part))
  ) {
    throw new Error('探针主机名无效。')
  }
  const port = match[3] ? Number(match[3]) : scheme === 'https' ? 443 : 80
  if (port < 1 || port > 65535) throw new Error('端口必须在 1–65535 之间。')
  const standard = scheme === 'https' ? 443 : 80
  return `${scheme}://${host}${port === standard ? '' : `:${port}`}`
}

function probeConfig(originA, originB, httpOrigin) {
  if (![originA, originB, httpOrigin].some((value) => value.trim())) return null
  const a = normalizeOrigin(originA, 'https')
  const b = normalizeOrigin(originB, 'https')
  if (a === b) throw new Error('A 和 B 必须是不同的 HTTPS 源。')
  return {
    a,
    b,
    downgrade: httpOrigin.trim() ? normalizeOrigin(httpOrigin, 'http') : '',
  }
}

function request(url, cookie) {
  const header = { Accept: 'application/json' }
  if (cookie) header.Cookie = cookie
  return new Promise((resolve) => {
    $http.get({ url, header, timeout: 8, handler: resolve })
  })
}

function receiveJson(result) {
  if (result?.response?.statusCode !== 200) {
    throw new Error(networkSummary(result))
  }
  if (result.data && typeof result.data === 'object') return result.data
  try {
    return JSON.parse(result.rawData?.string ?? result.data)
  } catch {
    throw new Error('探针返回了无法读取的 JSON')
  }
}

function networkSummary(result) {
  const status = result?.response?.statusCode
  const code = result?.error?.code
  if (status) return `客户端 HTTP ${status}`
  return typeof code === 'number'
    ? `iOS 网络错误 ${code}`
    : '客户端没有收到 HTTP 响应'
}

function blocked(detail) {
  return { state: 'blocked', detail }
}

async function sample(config, origin, scenario, status, sendCookie = true) {
  const nonce = Math.random().toString(36).slice(2, 12).padEnd(10, '0')
  const id = `p${Date.now().toString(36)}_${(++sequence).toString(36)}_${nonce}`
  const path = `${probePath}/${id}/${scenario}`
  let result
  try {
    result = await request(
      `${origin}${path}${status ? `?status=${status}` : ''}`,
      sendCookie ? `booru_probe=${id}` : undefined,
    )
  } catch {
    // The probe can still have observed one or more hops.
  }

  let report
  try {
    report = receiveJson(await request(`${config.a}${path}/report`))
  } catch (error) {
    return {
      outcome: blocked(
        `${networkSummary(result)} · 读不到探针报告（${error.message}）`,
      ),
    }
  }

  if (report?.scenario === scenario && report.initial === null) {
    return { outcome: blocked(`探针未观测到首个请求 · ${networkSummary(result)}`) }
  }
  if (report?.scenario !== scenario || report.redirectStatus !== (status ?? null)) {
    return {
      outcome: blocked(`${networkSummary(result)} · 探针报告与本次请求不一致`),
    }
  }
  return { report, network: networkSummary(result) }
}

function observation(hop, origin) {
  if (hop == null) return '未抵达'
  if (
    hop.origin !== origin ||
    typeof hop.cookieReceived !== 'boolean' ||
    typeof hop.hasProbeCookie !== 'boolean'
  )
    return '报告不匹配'
  if (hop.cookieReceived) return '收到本次标记'
  return hop.hasProbeCookie ? '收到其他探针标记' : '无探针标记'
}

function checkLibraryCookies(booru) {
  const { BooruClass, BooruError, Site, forSite } = booru
  const options = { cookie: 'booru_probe=offline-test' }
  const board = forSite('sb', undefined, options)
  if (!(board instanceof BooruClass) || board.site.insecure) {
    throw new Error('未能使用合法 Cookie 创建 HTTPS 站点实例。')
  }

  const checks = [
    [
      '缺少等号',
      () => forSite('sb', undefined, { cookie: 'booru_probe' }),
      /name=value/,
    ],
    [
      '请求头含换行',
      () => forSite('sb', undefined, { cookie: 'booru_probe=one\ntwo' }),
      /Invalid Cookie header/,
    ],
    [
      'Cloudflare 挑战 Cookie',
      () => forSite('sb', undefined, { cookie: 'cf_clearance=offline-test' }),
      /Cloudflare challenge cookies are unsupported/,
    ],
    [
      'HTTP 站点',
      () =>
        new BooruClass(
          new Site({ ...board.site, insecure: true }),
          undefined,
          options,
        ),
      /Custom cookies require HTTPS/,
    ],
  ]
  for (const [label, construct, message] of checks) {
    try {
      construct()
    } catch (error) {
      if (error instanceof BooruError && message.test(error.message)) continue
      throw new Error(`${label}未返回预期的 BooruError。`)
    }
    throw new Error(`${label}未触发 Cookie 校验。`)
  }
  return '合法 Cookie 可用于 HTTPS 实例，4 种无效配置均在创建实例时被拒绝'
}

function makeCookieChecks(config) {
  const successfulDirect = new Set()
  const check = (title, run) => ({ title, run })
  const requireConfig = (run) =>
    config ? run() : blocked('请先配置两个自己的 HTTPS 探针源')

  function direct(label, origin, sendCookie) {
    return check(
      `HTTPS ${label} · ${sendCookie ? '直接发送' : '无自定义 Cookie'}`,
      () =>
        requireConfig(async () => {
          const { outcome, report, network } = await sample(
            config,
            origin,
            'direct',
            null,
            sendCookie,
          )
          if (outcome) return outcome
          const seen = observation(report.initial, origin)
          const detail = `${label} ${seen} · ${network}`
          if (!report.initial || seen === '报告不匹配') return blocked(detail)
          if (sendCookie) {
            if (seen !== '收到本次标记') throw new Error(detail)
            successfulDirect.add(origin)
          } else if (report.initial.hasProbeCookie) {
            throw new Error(detail)
          }
          return detail
        }),
    )
  }

  function redirect(title, scenario, status, target) {
    return check(title, () =>
      requireConfig(async () => {
        if (!target) return blocked('未配置可选的 HTTP 降级目标')
        if (
          !successfulDirect.has(config.a) ||
          (target === config.b && !successfulDirect.has(config.b)) ||
          (scenario === 'return' && !successfulDirect.has(config.b))
        ) {
          return blocked('HTTPS 直连未确认，无法判定重定向')
        }
        const { outcome, report, network } = await sample(
          config,
          config.a,
          scenario,
          status,
        )
        if (outcome) return outcome
        const initial = observation(report.initial, config.a)
        const intermediate =
          scenario === 'return'
            ? observation(report.intermediate, config.b)
            : null
        const final = observation(report.final, target)
        const detail = [
          `起跳 ${initial}`,
          ...(intermediate ? [`中转 ${intermediate}`] : []),
          `落点 ${final}`,
          network,
        ].join(' · ')
        if (
          scenario !== 'same' &&
          (report.intermediate?.hasProbeCookie || report.final?.hasProbeCookie)
        ) {
          throw new Error(detail)
        }
        if (
          initial !== '收到本次标记' ||
          !report.final ||
          final === '报告不匹配' ||
          (scenario === 'return' && intermediate !== '无探针标记')
        ) {
          return blocked(detail)
        }
        if (scenario === 'same' && final !== '收到本次标记')
          throw new Error(detail)
        return detail
      }),
    )
  }

  return [
    check('库的自定义 Cookie 校验', () =>
      checkLibraryCookies(require('./booru')),
    ),
    direct('A', config?.a, true),
    direct('B', config?.b, true),
    direct('A', config?.a, false),
    direct('B', config?.b, false),
    ...redirectCodes.map((status) =>
      redirect(`同源 A → A · ${status}`, 'same', status, config?.a),
    ),
    ...redirectCodes.map((status) =>
      redirect(`跨源 A → B · ${status}`, 'cross', status, config?.b),
    ),
    redirect('跨源往返 A → B → A · 302', 'return', 302, config?.a),
    redirect('HTTPS → HTTP 降级 · 302', 'downgrade', 302, config?.downgrade),
  ]
}

module.exports = { checkLibraryCookies, makeCookieChecks, probeConfig }
