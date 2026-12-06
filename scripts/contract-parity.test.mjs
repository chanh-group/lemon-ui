import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseArray,
  parseNumber,
  parseObject,
  parseString,
  same,
  subset,
} from './contract-parity.mjs'

test('parses literal objects including quoted punctuation', () => {
  assert.deepEqual(
    parseObject(`export const EVENTS = { JOIN: 'chat:join', ERROR: "error" } as const`, 'EVENTS'),
    { JOIN: 'chat:join', ERROR: 'error' },
  )
})

test('rejects non-literal, spread, and duplicate object entries', () => {
  assert.throws(
    () => parseObject('export const VALUES = { A: source }', 'VALUES'),
    /VALUES\.A must be a string literal/,
  )
  assert.throws(
    () => parseObject('export const VALUES = { ...source }', 'VALUES'),
    /unsupported property/,
  )
  assert.throws(
    () => parseObject("export const VALUES = { A: 'one', A: 'two' }", 'VALUES'),
    /duplicate key A/,
  )
})

test('parses literal arrays with emoji and rejects unsupported or duplicate elements', () => {
  assert.deepEqual(parseArray(`const EMOJIS = ['👍', '❤️', '😆'] as const`, 'EMOJIS'), [
    '👍',
    '❤️',
    '😆',
  ])
  assert.throws(() => parseArray('const VALUES = [first]', 'VALUES'), /must be a string literal/)
  assert.throws(
    () => parseArray('const VALUES = [...values]', 'VALUES'),
    /must be a string literal/,
  )
  assert.throws(() => parseArray("const VALUES = ['same', 'same']", 'VALUES'), /duplicate values/)
})

test('accepts direct integer constants and rejects math, duplicates, and unsafe values', () => {
  assert.equal(parseNumber('export const PAGE_SIZE = 1_000', 'PAGE_SIZE'), 1000)
  assert.throws(
    () => parseNumber('export const PAGE_SIZE = BASE_SIZE', 'PAGE_SIZE'),
    /must be a numeric literal/,
  )
  assert.throws(
    () => parseNumber('export const PAGE_SIZE = 1 + 2', 'PAGE_SIZE'),
    /must be a numeric literal/,
  )
  assert.throws(
    () => parseNumber('export const PAGE_SIZE = 9007199254740992', 'PAGE_SIZE'),
    /safe integer/,
  )
  assert.throws(
    () => parseNumber('export const PAGE_SIZE = 1; export const PAGE_SIZE = 2', 'PAGE_SIZE'),
    /Duplicate exported constant PAGE_SIZE/,
  )
})

test('labels the UI side first and names the side a subset check expects', () => {
  assert.throws(
    () => same('ui-value', 'backend-value', 'TOKEN'),
    /UI: "ui-value"[\s\S]*backend: "backend-value"/,
  )
  assert.throws(
    () => subset({ A: 'a' }, { A: 'b' }, 'entries', 'backend (must define every UI code)'),
    /backend \(must define every UI code\) is missing or changes entries: \{"A":"b"\}/,
  )
  assert.doesNotThrow(() => subset({ A: 'a', B: 'b' }, { A: 'a' }, 'entries', 'UI'))
})

test('accepts only direct string constants and rejects invalid TypeScript', () => {
  assert.equal(parseString(`export const TOKEN = '[attachment]'`, 'TOKEN'), '[attachment]')
  assert.throws(
    () => parseString('export const TOKEN = PREFIX + "suffix"', 'TOKEN'),
    /must be a string literal/,
  )
  assert.throws(
    () => parseObject('export const VALUES = { A: ', 'VALUES'),
    /Invalid TypeScript source/,
  )
})
