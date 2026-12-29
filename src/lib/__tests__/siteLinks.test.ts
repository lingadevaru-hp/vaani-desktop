import { describe, expect, it } from 'vitest'
import { siteUrl } from '../siteLinks'

describe('siteUrl', () => {
  it('prefixes the locale the site serves', () => {
    expect(siteUrl('privacy', 'zh')).toBe('https://vaani.thoshan.workers.dev/zh/privacy')
    expect(siteUrl('terms', 'ja')).toBe('https://vaani.thoshan.workers.dev/ja/terms')
  })

  it('falls back to English for regional or unknown languages', () => {
    expect(siteUrl('download', 'en-US')).toBe('https://vaani.thoshan.workers.dev/en/download')
    expect(siteUrl('privacy', 'xx')).toBe('https://vaani.thoshan.workers.dev/en/privacy')
  })
})
