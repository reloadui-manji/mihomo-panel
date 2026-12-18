import { beforeEach, describe, expect, it } from 'vitest'
import { backendFromLocation, normalizeUrl, saveBackend } from '../src/api/backend'
import { ApiError, request, streamUrl } from '../src/api/client'
import { mockFetch } from './helpers'

describe('backend helpers', () => {
  it('normalizes controller URLs', () => {
    expect(normalizeUrl('127.0.0.1:9090/')).toBe('http://127.0.0.1:9090')
    expect(normalizeUrl(' https://box.lan:9443// ')).toBe('https://box.lan:9443')
  })

  it('reads hostname/port/secret from the page URL', () => {
    window.history.replaceState(null, '', '/?hostname=10.0.0.2&port=9090&secret=abc')
    expect(backendFromLocation()).toEqual({ url: 'http://10.0.0.2:9090', secret: 'abc' })
    window.history.replaceState(null, '', '/')
    expect(backendFromLocation()).toBeNull()
  })
})

describe('client', () => {
  beforeEach(() => saveBackend({ url: 'http://127.0.0.1:9090', secret: 's3cret' }))

  it('sends the secret as a bearer token and encodes the query', async () => {
    const calls = mockFetch(() => ({ body: { version: 'v1.19.0' } }))
    await expect(request('/version', { query: { a: 'x y', skip: undefined } })).resolves.toEqual({ version: 'v1.19.0' })
    expect(calls[0].headers.Authorization).toBe('Bearer s3cret')
    expect(calls[0].search.get('a')).toBe('x y')
    expect(calls[0].search.has('skip')).toBe(false)
  })

  it('turns a 401 into a readable error', async () => {
    mockFetch(() => ({ status: 401, body: {} }))
    await expect(request('/version')).rejects.toMatchObject({ status: 401, message: '密钥不正确' })
  })

  it('passes through mihomo error messages', async () => {
    mockFetch(() => ({ status: 400, body: { message: 'Body invalid' } }))
    const error = await request('/configs').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).message).toBe('Body invalid')
  })

  it('builds WebSocket URLs with the token', () => {
    expect(streamUrl('/logs', { level: 'info' })).toBe('ws://127.0.0.1:9090/logs?level=info&token=s3cret')
    saveBackend({ url: 'https://box.lan', secret: '' })
    expect(streamUrl('/traffic')).toBe('wss://box.lan/traffic')
  })
})
