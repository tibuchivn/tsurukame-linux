// Mnemonic markup parsing, pinned by the Swift MarkupFormatter via the corpus.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { parseFormattedText } from '../src/srs/markup.js'

interface Golden {
  case: { id: string; mode?: string; answer: string }
  expected: { value?: string }
}

const fixturePath = fileURLToPath(
  new URL('../oracle/fixtures/answer_checker.golden.jsonl', import.meta.url),
)

const markupCases = readFileSync(fixturePath, 'utf8')
  .split('\n')
  .filter((line) => line.trim() !== '')
  .map((line) => JSON.parse(line) as Golden)
  .filter((golden) => golden.case.mode === 'markup')

describe('markup corpus', () => {
  it('has the upstream cases', () => {
    expect(markupCases.length).toBeGreaterThanOrEqual(14)
    expect(markupCases.map((golden) => golden.case.answer)).toContain(
      'a[ja]b[b]c[i]d[/i]e[/b]f[/ja]g',
    )
  })
})

describe('parseFormattedText matches the original Swift implementation', () => {
  for (const golden of markupCases) {
    it(`${golden.case.id} ${JSON.stringify(golden.case.answer).slice(0, 48)}`, () => {
      const expected = JSON.parse(golden.expected.value ?? '[]') as unknown
      expect(parseFormattedText(golden.case.answer)).toEqual(expected)
    })
  }
})
