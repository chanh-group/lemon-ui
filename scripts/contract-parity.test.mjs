import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseArray,
  parseNumber,
  parseObject,
  parsePermissions,
  parseString,
  parseStringUnion,
  same,
  subset,
  verifyContracts,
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
  assert.equal(parseNumber('export const PAGE_SIZE = 5 * (1024 * 1024)', 'PAGE_SIZE'), 5242880)
  assert.throws(
    () => parseNumber('export const PAGE_SIZE = 2 * unknown', 'PAGE_SIZE'),
    /numeric literal/,
  )
  assert.throws(
    () => parseNumber('export const PAGE_SIZE = 9007199254740991 * 2', 'PAGE_SIZE'),
    /safe integer/,
  )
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

test('parses exported string unions strictly', () => {
  assert.deepEqual(parseStringUnion("export type Kind = 'A' | 'B'", 'Kind'), ['A', 'B'])
  assert.throws(
    () => parseStringUnion("export type Kind = 'A' | Other", 'Kind'),
    /string literal union/,
  )
  assert.throws(() => parseStringUnion("export type Kind = 'A' | 'A'", 'Kind'), /duplicate values/)
  assert.throws(() => parseStringUnion("type Kind = 'A' | 'B'", 'Kind'), /Missing exported type/)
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

// The fixture is self-contained; parser tests do not require a backend checkout.
function callFixture() {
  const root = mkdtempSync(join(tmpdir(), 'lemon-call-contract-'))
  const ui = join(root, 'ui'),
    backend = join(root, 'backend')
  const ownRoot = fileURLToPath(new URL('..', import.meta.url))
  const put = (base, path, text) => {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), text)
  }
  const read = (path) => readFileSync(join(ownRoot, path), 'utf8')
  for (const path of [
    'src/domain/realtime/constants.ts',
    'src/config/constants.ts',
    'src/features/call/constants.ts',
    'src/features/story/constants.ts',
    'src/features/story/types/story.types.ts',
    'src/features/messaging/components/conversation/MessageReactionPicker.tsx',
    'src/features/conversation/utils/chat.mapper.ts',
    'src/infrastructure/api/error-codes.ts',
    'src/features/friend/types/relationship.types.ts',
  ])
    put(ui, path, read(path))
  put(backend, 'src/domain/realtime/constants.ts', read('src/domain/realtime/constants.ts'))
  put(
    backend,
    'src/domain/friend/policy.ts',
    read('src/features/friend/types/relationship.types.ts'),
  )
  put(backend, 'src/utils/errors/codes.ts', read('src/infrastructure/api/error-codes.ts'))
  put(backend, 'src/domain/call/constants.ts', read('src/features/call/constants.ts'))
  const constants = read('src/config/constants.ts'),
    preview = read('src/features/conversation/utils/chat.mapper.ts')
  const story = read('src/features/story/constants.ts')
  const numericFile = (path, pairs) =>
    put(
      backend,
      path,
      pairs
        .map(
          ([target, source, text = constants]) =>
            `export const ${target} = ${parseNumber(text, source)}`,
        )
        .join('\n'),
    )
  numericFile(
    'src/domain/user/constants.ts',
    [
      'FULL_NAME_MIN_LENGTH',
      'FULL_NAME_MAX_LENGTH',
      'USERNAME_MIN_LENGTH',
      'USERNAME_MAX_LENGTH',
      'USER_BIO_MAX_LENGTH',
      'USER_SEARCH_MIN_LENGTH',
    ].map((name) => [name, name]),
  )
  numericFile(
    'src/domain/auth/constants.ts',
    ['PASSWORD_MIN_LENGTH', 'OTP_LENGTH'].map((name) => [name, name]),
  )
  numericFile('src/utils/cache/constants.ts', [
    ['MAX_OTP_ATTEMPTS', 'MAX_OTP_ATTEMPTS'],
    ['USER_AVATAR_MAX_BYTES', 'AVATAR_MAX_BYTES'],
    ['CHAT_MAX_FILE_BYTES', 'CHAT_UPLOAD_MAX_BYTES'],
    ['STORY_MAX_IMAGE_BYTES', 'STORY_MAX_MEDIA_BYTES', story],
    ['STORY_MAX_VIDEO_BYTES', 'STORY_MAX_MEDIA_BYTES', story],
  ])
  numericFile('src/domain/story/constants.ts', [
    ['STORY_MAX_CAPTION_LENGTH', 'STORY_MAX_CAPTION_LENGTH'],
    ['STORY_STORAGE_LIMIT_BYTES', 'STORY_STORAGE_FALLBACK_BYTES', story],
  ])
  const storyFile = join(backend, 'src/domain/story/constants.ts')
  writeFileSync(
    storyFile,
    readFileSync(storyFile, 'utf8') +
      `\nexport const ALLOWED_STORY_EMOJIS = ${JSON.stringify(parseStringUnion(read('src/features/story/types/story.types.ts'), 'StoryReactionType'))} as const`,
  )
  put(
    backend,
    'src/domain/pagination.constants.ts',
    [
      ['DEFAULT_PAGE_SIZE', 'FRIEND_REQUESTS_PAGE_SIZE'],
      ['MAX_PAGE_SIZE', 'FRIENDS_PAGE_SIZE'],
      ['DEFAULT_MESSAGE_PAGE_SIZE', 'MESSAGE_PAGE_SIZE'],
    ]
      .map(([target, source]) => `export const ${target} = ${parseNumber(constants, source)}`)
      .join('\n'),
  )
  put(
    backend,
    'src/domain/message/constants.ts',
    [
      ...[
        'ATTACHMENT_PREVIEW_TOKEN',
        'MESSAGE_REVOKED_PREVIEW_TOKEN',
        'STORY_REACTION_PREVIEW_TOKEN',
      ].map((name) => `export const ${name} = ${JSON.stringify(parseString(preview, name))}`),
      `export const MESSAGE_MAX_BODY_LENGTH = ${parseNumber(constants, 'MESSAGE_MAX_BODY_LENGTH')}`,
      `export const ALLOWED_MESSAGE_REACTIONS = ${JSON.stringify(parseArray(read('src/features/messaging/components/conversation/MessageReactionPicker.tsx'), 'MESSAGE_EMOJIS'))}`,
    ].join('\n'),
  )
  return {
    ui,
    backend,
    callFile: join(backend, 'src/domain/call/constants.ts'),
    dispose: () => rmSync(root, { recursive: true, force: true }),
  }
}

for (const [path, names] of [
  [
    'src/domain/user/constants.ts',
    [
      'FULL_NAME_MIN_LENGTH',
      'FULL_NAME_MAX_LENGTH',
      'USERNAME_MIN_LENGTH',
      'USERNAME_MAX_LENGTH',
      'USER_BIO_MAX_LENGTH',
      'USER_SEARCH_MIN_LENGTH',
    ],
  ],
  ['src/domain/auth/constants.ts', ['PASSWORD_MIN_LENGTH', 'OTP_LENGTH']],
  [
    'src/utils/cache/constants.ts',
    [
      'MAX_OTP_ATTEMPTS',
      'USER_AVATAR_MAX_BYTES',
      'CHAT_MAX_FILE_BYTES',
      'STORY_MAX_IMAGE_BYTES',
      'STORY_MAX_VIDEO_BYTES',
    ],
  ],
  ['src/domain/story/constants.ts', ['STORY_MAX_CAPTION_LENGTH', 'STORY_STORAGE_LIMIT_BYTES']],
]) {
  for (const name of names)
    test(`paired parity rejects changed ${name}`, () => {
      const fixture = callFixture()
      try {
        const file = join(fixture.backend, path)
        const source = readFileSync(file, 'utf8')
        const changed = source.replace(new RegExp(`(export const ${name} = )\\d+`), '$199999999')
        assert.notEqual(changed, source)
        writeFileSync(file, changed)
        assert.throws(() => verifyContracts(fixture.ui, fixture.backend), new RegExp(name))
      } finally {
        fixture.dispose()
      }
    })
}

test('paired parity rejects changed story reaction wire values', () => {
  const fixture = callFixture()
  try {
    const file = join(fixture.backend, 'src/domain/story/constants.ts')
    const source = readFileSync(file, 'utf8')
    const changed = source.replace('👍', 'DRIFT')
    assert.notEqual(changed, source)
    writeFileSync(file, changed)
    assert.throws(
      () => verifyContracts(fixture.ui, fixture.backend),
      /story reaction wire values differ/,
    )
  } finally {
    fixture.dispose()
  }
})

for (const name of [
  'CALL_MEDIA',
  'CALL_STATUS',
  'CALL_END_REASON',
  'CALL_REJECT_REASON',
  'CALL_END_REQUEST_REASON',
]) {
  test(`paired parity rejects a changed ${name} wire value`, () => {
    const fixture = callFixture()
    try {
      verifyContracts(fixture.ui, fixture.backend)
      const source = readFileSync(fixture.callFile, 'utf8')
      const values = parseObject(source, name)
      values[Object.keys(values)[0]] = 'DRIFT'
      writeFileSync(
        fixture.callFile,
        source.replace(
          new RegExp(`export const ${name} = \\{[\\s\\S]*?\\} as const`),
          `export const ${name} = ${JSON.stringify(values)} as const`,
        ),
      )
      assert.throws(
        () => verifyContracts(fixture.ui, fixture.backend),
        new RegExp(`${name} differ.*\\nUI:.*\\nbackend:`),
      )
    } finally {
      fixture.dispose()
    }
  })
}

for (const [label, mutate, pattern] of [
  [
    'missing group',
    (s) => s.replace('export const CALL_MEDIA', 'export const OTHER_MEDIA'),
    /Missing exported constant CALL_MEDIA/,
  ],
  [
    'extra key',
    (s) => s.replace('CALL_MEDIA = {', "CALL_MEDIA = { EXTRA: 'EXTRA',"),
    /CALL_MEDIA differ at EXTRA/,
  ],
  ['missing key', (s) => s.replace(/VIDEO: 'VIDEO',?/, ''), /CALL_MEDIA differ at VIDEO/],
  [
    'duplicate key',
    (s) => s.replace('CALL_MEDIA = {', "CALL_MEDIA = { VOICE: 'VOICE',"),
    /duplicate key VOICE/,
  ],
  [
    'non-literal value',
    (s) => s.replace("VOICE: 'VOICE'", 'VOICE: externalValue'),
    /must be a string literal/,
  ],
]) {
  test(`paired parity rejects ${label}`, () => {
    const fixture = callFixture()
    try {
      writeFileSync(fixture.callFile, mutate(readFileSync(fixture.callFile, 'utf8')))
      assert.throws(() => verifyContracts(fixture.ui, fixture.backend), pattern)
    } finally {
      fixture.dispose()
    }
  })
}

test('paired parity ignores call property order and fails for a missing source file', () => {
  const fixture = callFixture()
  try {
    let source = readFileSync(fixture.callFile, 'utf8')
    const values = Object.fromEntries(Object.entries(parseObject(source, 'CALL_MEDIA')).reverse())
    source = source.replace(
      /export const CALL_MEDIA = \{[\s\S]*?\} as const/,
      `export const CALL_MEDIA = ${JSON.stringify(values)} as const`,
    )
    writeFileSync(fixture.callFile, source)
    assert.doesNotThrow(() => verifyContracts(fixture.ui, fixture.backend))
    rmSync(fixture.callFile)
    assert.throws(() => verifyContracts(fixture.ui, fixture.backend), /ENOENT/)
  } finally {
    fixture.dispose()
  }
})

test('relationship permissions reject optional, non-boolean and duplicate fields', () => {
  assert.deepEqual(
    parsePermissions(
      'export interface RelationshipSnapshot { permissions: { send: boolean; call: boolean } }',
    ),
    ['call', 'send'],
  )
  for (const members of ['send?: boolean', 'send: string', 'send: boolean; send: boolean', ''])
    assert.throws(() =>
      parsePermissions(`export interface RelationshipSnapshot { permissions: { ${members} } }`),
    )
})

test('paired parity catches changed relationship states and missing capabilities', () => {
  const f = callFixture(),
    path = join(f.backend, 'src/domain/friend/policy.ts')
  try {
    const source = readFileSync(path, 'utf8')
    writeFileSync(path, source.replace("NONE: 'NONE'", "NONE: 'DRIFT'"))
    assert.throws(() => verifyContracts(f.ui, f.backend), /RELATIONSHIP_STATE differ/)
    writeFileSync(path, source.replace('issueCallToken: boolean', 'otherCapability: boolean'))
    assert.throws(() => verifyContracts(f.ui, f.backend), /relationship permissions differ/)
  } finally {
    f.dispose()
  }
})
