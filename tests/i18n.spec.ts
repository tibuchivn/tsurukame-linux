// i18n: both locales stay complete, interpolation works, and the locale persists.
import { describe, expect, it } from 'vitest'
import { get } from 'svelte/store'

import { LOCALES, isLocale, locale, setLocale, translate, tt } from '../src/ui/i18n.js'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings.js'

describe('locales', () => {
  it('have exactly the same keys', () => {
    const viKeys = Object.keys(LOCALES.vi).sort()
    const enKeys = Object.keys(LOCALES.en).sort()

    const missingInEn = viKeys.filter((key) => !(key in LOCALES.en))
    const missingInVi = enKeys.filter((key) => !(key in LOCALES.vi))
    expect({ missingInEn, missingInVi }).toEqual({ missingInEn: [], missingInVi: [] })
    expect(viKeys).toEqual(enKeys)
  })

  it('cover every SRS stage name in both languages', () => {
    for (let stage = 0; stage <= 9; stage += 1) {
      expect(LOCALES.vi[`stage.${stage}`]).toBeDefined()
      expect(LOCALES.en[`stage.${stage}`]).toBeDefined()
    }
  })

  it('has no empty strings', () => {
    for (const [name, table] of Object.entries(LOCALES)) {
      const empty = Object.entries(table)
        .filter(([, value]) => value.trim() === '')
        .map(([key]) => key)
      expect({ name, empty }).toEqual({ name, empty: [] })
    }
  })
})

describe('translate', () => {
  it('interpolates named placeholders', () => {
    expect(translate('lessons.remaining', { learned: 3, count: 4 }, 'vi')).toBe(
      '3 đã học · 4 còn lại',
    )
    expect(translate('lessons.remaining', { learned: 3, count: 4 }, 'en')).toBe(
      '3 learned · 4 left',
    )
  })

  it('leaves unknown placeholders untouched instead of printing undefined', () => {
    expect(translate('lessons.remaining', { learned: 1 }, 'en')).toContain('{count}')
  })

  it('falls back to the key when a translation is missing', () => {
    expect(translate('nope.not.there', {}, 'en')).toBe('nope.not.there')
  })

  it('reads the current locale through tt()', () => {
    setLocale('en')
    expect(tt('common.back')).toBe('Back')
    expect(get(locale)).toBe('en')

    setLocale('vi')
    expect(tt('common.back')).toBe('Quay lại')
  })

  it('only accepts known locales', () => {
    expect(isLocale('en')).toBe(true)
    expect(isLocale('vi')).toBe(true)
    expect(isLocale('fr')).toBe(false)
    expect(isLocale(undefined)).toBe(false)
  })
})

describe('settings carry the locale', () => {
  it('defaults to Vietnamese and keeps a valid choice', () => {
    expect(DEFAULT_SETTINGS.uiLocale).toBe('vi')
    expect(normalizeSettings({ uiLocale: 'en' }).uiLocale).toBe('en')
    expect(normalizeSettings({ uiLocale: 'vi' }).uiLocale).toBe('vi')
  })

  it('falls back to Vietnamese for unknown values', () => {
    expect(normalizeSettings({ uiLocale: 'fr' }).uiLocale).toBe('vi')
    expect(normalizeSettings({ uiLocale: 42 }).uiLocale).toBe('vi')
  })
})
