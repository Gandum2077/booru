import { fetch } from 'undici'
import { BooruError } from '../Constants'
import type { HttpTransport } from './HttpTransport'

export { deprecate } from 'node:util'

declare const window: { fetch: typeof fetch } | undefined

// Keep using the browser's fetch when the Node entry is bundled for the web.
const browserFetch =
  typeof window === 'undefined' ? undefined : window.fetch.bind(window)

export const transport: HttpTransport = {
  supportsCookies: () => typeof window === 'undefined',
  async get(url, headers, cookieOrigin) {
    if (cookieOrigin !== undefined && new URL(url).origin !== cookieOrigin) {
      throw new BooruError(
        'Cookie request origin must match the configured site',
      )
    }

    // Undici removes the Cookie header on redirects to a different origin.
    const request = cookieOrigin === undefined ? (browserFetch ?? fetch) : fetch
    const response = await request(url, { headers })
    return {
      status: response.status,
      header: (name) => response.headers.get(name) ?? undefined,
      body: await response.text(),
    }
  },
}
