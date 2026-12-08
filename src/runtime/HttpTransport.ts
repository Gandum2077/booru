export type HttpHeaders = Record<string, string>

export interface HttpResponse {
  status: number
  header(name: string): string | undefined
  body: string
}

export interface HttpTransport {
  get(
    url: string,
    headers: HttpHeaders,
    cookieOrigin?: string,
  ): Promise<HttpResponse>
  supportsCookies(): boolean
}
