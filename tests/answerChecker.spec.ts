// Golden-master tests: every expectation here was produced by the ORIGINAL
// Swift AnswerChecker running under swift-corelibs-foundation on Linux
// (see oracle/ and ORACLE-README.md). Regenerate with `bash oracle/scripts/regen.sh`.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  checkAnswer,
  convertKatakanaToHiragana,
  normalizedString,
} from '../src/srs/answerChecker.js'
import type { AnswerResult, Subject, SubjectSource, TaskType } from '../src/srs/types.js'

interface GoldenCase {
  id: string
  mode?: 'normalize' | 'katakana_to_hiragana'
  taskType: TaskType
  answer: string
  subject: Subject
  studyMaterials?: { meaningSynonyms?: string[] }
  components?: { id: number; subject: Subject }[]
}

interface Golden {
  case: GoldenCase
  expected: { result?: string; ranges?: { location: number; length: number }[]; value?: string }
}

const fixturePath = fileURLToPath(
  new URL('../oracle/fixtures/answer_checker.golden.jsonl', import.meta.url),
)

const goldens: Golden[] = readFileSync(fixturePath, 'utf8')
  .split('\n')
  .filter((line) => line.trim() !== '')
  .map((line) => JSON.parse(line) as Golden)

function makeSource(components: GoldenCase['components']): SubjectSource {
  const byId = new Map<number, Subject>()
  for (const component of components ?? []) {
    byId.set(component.id, component.subject)
  }
  return { getSubject: (id: number) => byId.get(id) }
}

/** The UI normalizes the field text before calling the checker (ReviewViewController). */
function answerAsTyped(goldenCase: GoldenCase): string {
  return normalizedString(goldenCase.answer, goldenCase.taskType)
}

describe('golden corpus', () => {
  it('is non-empty and covers every result kind', () => {
    expect(goldens.length).toBeGreaterThan(100)
    const kinds = new Set(goldens.map((golden) => golden.expected.result ?? 'value'))
    expect(kinds.size).toBeGreaterThanOrEqual(7)
  })
})

describe('answer checker matches the original Swift implementation', () => {
  for (const golden of goldens.filter((entry) => entry.case.mode === undefined)) {
    const testCase = golden.case
    it(`${testCase.id} ${testCase.taskType} "${testCase.answer}" on ${testCase.subject.japanese}`, () => {
      const actual = checkAnswer(
        answerAsTyped(testCase),
        testCase.subject,
        testCase.studyMaterials,
        testCase.taskType,
        makeSource(testCase.components),
      )

      expect(actual.result).toBe(golden.expected.result)
      expect(actual.ranges).toEqual(golden.expected.ranges)
    })
  }
})

describe('string helpers match the original Swift implementation', () => {
  const stringModes = ['normalize', 'katakana_to_hiragana']
  for (const golden of goldens.filter(
    (entry) => entry.case.mode !== undefined && stringModes.includes(entry.case.mode),
  )) {
    const testCase = golden.case
    it(`${testCase.id} ${testCase.mode} ${JSON.stringify(testCase.answer)}`, () => {
      const actual =
        testCase.mode === 'normalize'
          ? normalizedString(testCase.answer, testCase.taskType)
          : convertKatakanaToHiragana(testCase.answer)

      expect(actual).toBe(golden.expected.value)
    })
  }
})

// Type-level assertion that the port's result shape stays aligned with the corpus.
const _shapeCheck: (value: AnswerResult) => string = (value) => value.result
void _shapeCheck
