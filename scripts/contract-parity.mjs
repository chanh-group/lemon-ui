import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

function parseSource(source) {
  const file = ts.createSourceFile(
    'contract.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  if (file.parseDiagnostics.length) {
    throw new Error(
      `Invalid TypeScript source: ${file.parseDiagnostics
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
        .join('; ')}`,
    )
  }
  return file
}

function findConstant(source, name, requireExport = true) {
  const file = parseSource(source)
  const matches = []
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue
    const isExported = statement.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
    if (requireExport && !isExported) continue
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name)
        matches.push(declaration)
    }
  }
  if (matches.length !== 1) {
    throw new Error(
      `${matches.length ? 'Duplicate' : 'Missing'} ${requireExport ? 'exported ' : ''}constant ${name}`,
    )
  }
  if (!matches[0].initializer) throw new Error(`Missing initializer for ${name}`)
  return matches[0].initializer
}

function unwrapConstAssertion(expression) {
  return ts.isAsExpression(expression) &&
    ts.isTypeReferenceNode(expression.type) &&
    ts.isIdentifier(expression.type.typeName) &&
    expression.type.typeName.text === 'const'
    ? expression.expression
    : expression
}

function stringValue(expression, name) {
  if (!ts.isStringLiteral(expression)) throw new Error(`${name} must be a string literal`)
  return expression.text
}

export function parseObject(source, name) {
  const initializer = unwrapConstAssertion(findConstant(source, name))
  if (!ts.isObjectLiteralExpression(initializer))
    throw new Error(`${name} must be an object literal`)
  const result = {}
  for (const property of initializer.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      (property.name && ts.isComputedPropertyName(property.name))
    ) {
      throw new Error(`${name} contains an unsupported property`)
    }
    const key =
      property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
        ? property.name.text
        : undefined
    if (!key) throw new Error(`${name} contains a property without a literal key`)
    if (Object.hasOwn(result, key)) throw new Error(`${name} contains duplicate key ${key}`)
    result[key] = stringValue(property.initializer, `${name}.${key}`)
  }
  if (!Object.keys(result).length) throw new Error(`${name} must not be empty`)
  return result
}

export function parseArray(source, name) {
  const initializer = unwrapConstAssertion(findConstant(source, name, false))
  if (!ts.isArrayLiteralExpression(initializer)) throw new Error(`${name} must be an array literal`)
  const values = initializer.elements.map((element) => stringValue(element, name))
  if (!values.length) throw new Error(`${name} must not be empty`)
  if (new Set(values).size !== values.length) throw new Error(`${name} contains duplicate values`)
  return values
}

export function parseNumber(source, name) {
  const initializer = findConstant(source, name)
  if (!ts.isNumericLiteral(initializer)) throw new Error(`${name} must be a numeric literal`)
  const value = Number(initializer.text.replaceAll('_', ''))
  if (!Number.isSafeInteger(value)) throw new Error(`${name} must be a safe integer`)
  return value
}

export function parseString(source, name) {
  return stringValue(findConstant(source, name), name)
}

export function same(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${label} differ:\nUI: ${JSON.stringify(actual)}\nbackend: ${JSON.stringify(expected)}`,
    )
  }
}

export function sameObject(actual, expected, label) {
  const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort()
  const mismatches = keys.filter((key) => actual[key] !== expected[key])
  if (mismatches.length) {
    throw new Error(
      `${label} differ at ${mismatches.join(', ')}\nUI: ${JSON.stringify(actual)}\nbackend: ${JSON.stringify(expected)}`,
    )
  }
}

export function subset(actual, expected, label, actualSide) {
  const missing = Object.entries(expected).filter(([key, value]) => actual[key] !== value)
  if (missing.length)
    throw new Error(
      `${label} differ; ${actualSide} is missing or changes entries: ${JSON.stringify(Object.fromEntries(missing))}`,
    )
}

export function verifyContracts(uiRoot, backendRoot) {
  const read = (root, path) => readFileSync(resolve(root, path), 'utf8')
  const uiRealtime = read(uiRoot, 'src/domain/realtime/constants.ts')
  const backendRealtime = read(backendRoot, 'src/domain/realtime/constants.ts')
  for (const name of ['SUBSCRIBE_EVENTS', 'REALTIME_EVENTS']) {
    subset(
      parseObject(uiRealtime, name),
      parseObject(backendRealtime, name),
      name,
      'UI (must cover every backend event)',
    )
  }

  const uiCall = read(uiRoot, 'src/features/call/constants.ts')
  const backendCall = read(backendRoot, 'src/domain/call/constants.ts')
  for (const name of [
    'CALL_MEDIA',
    'CALL_STATUS',
    'CALL_END_REASON',
    'CALL_REJECT_REASON',
    'CALL_END_REQUEST_REASON',
  ]) {
    sameObject(parseObject(uiCall, name), parseObject(backendCall, name), name)
  }

  const uiConstants = read(uiRoot, 'src/config/constants.ts')
  const uiMessage = read(
    uiRoot,
    'src/features/messaging/components/conversation/MessageReactionPicker.tsx',
  )
  const uiPreview = read(uiRoot, 'src/features/conversation/utils/chat.mapper.ts')
  const backendMessage = read(backendRoot, 'src/domain/message/constants.ts')
  const backendPagination = read(backendRoot, 'src/domain/pagination.constants.ts')
  for (const name of [
    'ATTACHMENT_PREVIEW_TOKEN',
    'MESSAGE_REVOKED_PREVIEW_TOKEN',
    'STORY_REACTION_PREVIEW_TOKEN',
  ]) {
    same(parseString(uiPreview, name), parseString(backendMessage, name), name)
  }
  same(
    parseNumber(uiConstants, 'MESSAGE_MAX_BODY_LENGTH'),
    parseNumber(backendMessage, 'MESSAGE_MAX_BODY_LENGTH'),
    'message max body length',
  )
  same(
    parseNumber(uiConstants, 'MESSAGE_PAGE_SIZE'),
    parseNumber(backendPagination, 'DEFAULT_MESSAGE_PAGE_SIZE'),
    'message page size',
  )
  same(
    parseNumber(uiConstants, 'FRIEND_REQUESTS_PAGE_SIZE'),
    parseNumber(backendPagination, 'DEFAULT_PAGE_SIZE'),
    'default page size',
  )
  same(
    parseNumber(uiConstants, 'FRIENDS_PAGE_SIZE'),
    parseNumber(backendPagination, 'MAX_PAGE_SIZE'),
    'maximum page size',
  )
  same(
    parseArray(uiMessage, 'MESSAGE_EMOJIS'),
    parseArray(backendMessage, 'ALLOWED_MESSAGE_REACTIONS'),
    'allowed message reactions',
  )

  const uiErrors = parseObject(read(uiRoot, 'src/infrastructure/api/error-codes.ts'), 'ERROR_CODES')
  const backendErrors = parseObject(read(backendRoot, 'src/utils/errors/codes.ts'), 'ERROR_CODES')
  subset(backendErrors, uiErrors, 'error codes', 'backend (must define every UI code)')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const backendRoot = process.argv[2]
  if (!backendRoot) throw new Error('Usage: node scripts/contract-parity.mjs <backend-source-root>')
  verifyContracts(process.cwd(), resolve(process.cwd(), backendRoot))
  console.log('UI/backend contract parity verified')
}
