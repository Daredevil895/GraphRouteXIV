import { describe, expect, it } from 'vitest'

import { resolveApiUrl } from '../api/client'

const ICON = '/api/v1/icons/22456.png'

describe('resolveApiUrl', () => {
  it('keeps the path when no base is configured', () => {
    expect(resolveApiUrl(ICON, '')).toBe(ICON)
    expect(resolveApiUrl(ICON)).toBe(ICON)
  })

  it('joins a base without a trailing slash', () => {
    expect(resolveApiUrl(ICON, 'https://api.example.com')).toBe(
      'https://api.example.com/api/v1/icons/22456.png',
    )
  })

  it('joins a base with trailing slashes without doubling them', () => {
    expect(resolveApiUrl(ICON, 'https://api.example.com/')).toBe(
      'https://api.example.com/api/v1/icons/22456.png',
    )
    expect(resolveApiUrl(ICON, 'https://api.example.com///')).toBe(
      'https://api.example.com/api/v1/icons/22456.png',
    )
  })

  it('adds the missing leading slash for a relative path', () => {
    expect(resolveApiUrl('api/v1/icons/1.png', 'https://api.example.com/')).toBe(
      'https://api.example.com/api/v1/icons/1.png',
    )
  })

  it('leaves absolute URLs untouched', () => {
    const xivapi = 'https://xivapi.com/i/022000/22456.png'
    expect(resolveApiUrl(xivapi, 'https://api.example.com')).toBe(xivapi)
    expect(resolveApiUrl('data:image/png;base64,AAAA', 'https://api.example.com')).toBe(
      'data:image/png;base64,AAAA',
    )
    expect(resolveApiUrl('//cdn.example.com/icon.png', 'https://api.example.com')).toBe(
      '//cdn.example.com/icon.png',
    )
  })

  it('returns undefined for null, empty and blank values', () => {
    expect(resolveApiUrl(null)).toBeUndefined()
    expect(resolveApiUrl(undefined)).toBeUndefined()
    expect(resolveApiUrl('')).toBeUndefined()
    expect(resolveApiUrl('   ')).toBeUndefined()
  })

  it('is idempotent when the base is applied twice', () => {
    const once = resolveApiUrl(ICON, 'https://api.example.com/')
    expect(resolveApiUrl(once, 'https://api.example.com/')).toBe(once)
  })
})
