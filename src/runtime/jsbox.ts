import { BooruError } from '../Constants'
import type { HttpHeaders, HttpTransport } from './HttpTransport'

interface JSBoxHttpResult {
  response?: {
    statusCode: number
    headers?: HttpHeaders
    expectedContentLength?: number
  } | null
  rawData?: { string?: string | null } | null
  error?: { localizedDescription?: string } | null
}

declare const $http:
  | {
      get(options: {
        url: string
        header: HttpHeaders
        handler(result: JSBoxHttpResult | null | undefined): void
      }): void
    }
  | undefined

export const jsboxTransport: HttpTransport = {
  supportsCookies: () => true,

  async get(url, headers, cookieOrigin) {
    // Booru builds absolute URLs with a slash after the configured site origin.
    if (cookieOrigin !== undefined && !url.startsWith(`${cookieOrigin}/`)) {
      throw new BooruError(
        'Cookie request origin must match the configured site',
      )
    }

    const http = typeof $http === 'undefined' ? undefined : $http
    if (typeof http?.get !== 'function') {
      throw new Error('JSBox $http.get is unavailable')
    }

    // The native client controls redirects and may forward explicit cookies.
    const result = await new Promise<JSBoxHttpResult | null | undefined>(
      (resolve) => http.get({ url, header: headers, handler: resolve }),
    )
    const { response, rawData, error } = result ?? {}
    if (
      !response ||
      !Number.isInteger(response.statusCode) ||
      response.statusCode < 100 ||
      response.statusCode > 599
    ) {
      const detail = error?.localizedDescription
      throw new Error(
        detail
          ? `JSBox HTTP request failed: ${detail}`
          : 'JSBox HTTP request returned no response',
      )
    }

    const { statusCode: status, expectedContentLength } = response
    // JSBox may already have parsed JSON in `data`. Keep the original text.
    const body = rawData?.string
    if (
      typeof body !== 'string' &&
      status >= 200 &&
      status < 300 &&
      status !== 204 &&
      status !== 205 &&
      expectedContentLength !== 0
    ) {
      throw new Error(`JSBox HTTP ${status} response has no raw body`)
    }

    const responseHeaders = new Map(
      Object.entries(response.headers ?? {}).map(([key, value]) => [
        key.toLowerCase(),
        value,
      ]),
    )
    return {
      status,
      header: (name) => responseHeaders.get(name.toLowerCase()),
      body: body ?? '',
    }
  },
}

export { jsboxTransport as transport }

export function deprecate(callback: () => void, message: string): () => void {
  let warned = false
  return () => {
    if (!warned) {
      warned = true
      if (typeof console !== 'undefined') console.warn?.(message)
    }
    callback()
  }
}
