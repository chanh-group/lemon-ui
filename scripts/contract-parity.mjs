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
  function valueOf(node) {
    if (ts.isNumericLiteral(node)) return Number(node.text.replaceAll('_', ''))
    if (ts.isParenthesizedExpression(node)) return valueOf(node.expression)
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken)
      return valueOf(node.left) * valueOf(node.right)
    throw new Error(`${name} must be a numeric literal or literal multiplication`)
  }
  const value = valueOf(initializer)
  if (!Number.isSafeInteger(value)) throw new Error(`${name} must be a safe integer`)
  return value
}

export function parseStringUnion(source, name) {
  const matches = parseSource(source).statements.filter(
    (statement) =>
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === name &&
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  )
  if (matches.length !== 1)
    throw new Error(`${matches.length ? 'Duplicate' : 'Missing'} exported type ${name}`)
  const type = matches[0].type
  if (!ts.isUnionTypeNode(type)) throw new Error(`${name} must be a string literal union`)
  const values = type.types.map((member) => {
    if (!ts.isLiteralTypeNode(member)) throw new Error(`${name} must be a string literal union`)
    return stringValue(member.literal, name)
  })
  if (new Set(values).size !== values.length) throw new Error(`${name} contains duplicate values`)
  return values
}

export function parseString(source, name) {
  return stringValue(findConstant(source, name), name)
}

export function parsePermissions(source) {
  const declaration = parseSource(source).statements.find(
    (node) => ts.isInterfaceDeclaration(node) && node.name.text === 'RelationshipSnapshot',
  )
  const property = declaration?.members.find(
    (node) => ts.isPropertySignature(node) && node.name.getText() === 'permissions',
  )
  if (!property?.type || !ts.isTypeLiteralNode(property.type))
    throw new Error('Missing RelationshipSnapshot.permissions type literal')
  const fields = property.type.members.map((node) => {
    if (
      !ts.isPropertySignature(node) ||
      node.questionToken ||
      node.type?.kind !== ts.SyntaxKind.BooleanKeyword
    )
      throw new Error('Relationship permissions must be required booleans')
    return node.name.getText()
  })
  if (!fields.length || new Set(fields).size !== fields.length)
    throw new Error('Relationship permissions must be nonempty and unique')
  return fields.sort()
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
  const uiRelationship = read(uiRoot, 'src/features/friend/types/relationship.types.ts')
  const backendRelationship = read(backendRoot, 'src/domain/friend/policy.ts')
  sameObject(
    parseObject(uiRelationship, 'RELATIONSHIP_STATE'),
    parseObject(backendRelationship, 'RELATIONSHIP_STATE'),
    'RELATIONSHIP_STATE',
  )
  same(
    parsePermissions(uiRelationship),
    parsePermissions(backendRelationship),
    'relationship permissions',
  )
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
  const backendUser = read(backendRoot, 'src/domain/user/constants.ts')
  const backendAuth = read(backendRoot, 'src/domain/auth/constants.ts')
  const backendStory = read(backendRoot, 'src/domain/story/constants.ts')
  const backendCache = read(backendRoot, 'src/utils/cache/constants.ts')
  const uiStory = read(uiRoot, 'src/features/story/constants.ts')
  for (const [uiSource, uiName, backendSource, backendName] of [
    ...[
      'FULL_NAME_MIN_LENGTH',
      'FULL_NAME_MAX_LENGTH',
      'USERNAME_MIN_LENGTH',
      'USERNAME_MAX_LENGTH',
      'USER_BIO_MAX_LENGTH',
      'USER_SEARCH_MIN_LENGTH',
    ].map((name) => [uiConstants, name, backendUser, name]),
    ...['PASSWORD_MIN_LENGTH', 'OTP_LENGTH'].map((name) => [uiConstants, name, backendAuth, name]),
    [uiConstants, 'STORY_MAX_CAPTION_LENGTH', backendStory, 'STORY_MAX_CAPTION_LENGTH'],
    [uiConstants, 'MAX_OTP_ATTEMPTS', backendCache, 'MAX_OTP_ATTEMPTS'],
    [uiConstants, 'AVATAR_MAX_BYTES', backendCache, 'USER_AVATAR_MAX_BYTES'],
    [uiConstants, 'CHAT_UPLOAD_MAX_BYTES', backendCache, 'CHAT_MAX_FILE_BYTES'],
    [uiStory, 'STORY_MAX_MEDIA_BYTES', backendCache, 'STORY_MAX_IMAGE_BYTES'],
    [uiStory, 'STORY_MAX_MEDIA_BYTES', backendCache, 'STORY_MAX_VIDEO_BYTES'],
    [uiStory, 'STORY_STORAGE_FALLBACK_BYTES', backendStory, 'STORY_STORAGE_LIMIT_BYTES'],
  ]) {
    same(
      parseNumber(uiSource, uiName),
      parseNumber(backendSource, backendName),
      `${uiName} / ${backendName}`,
    )
  }
  same(
    parseStringUnion(
      read(uiRoot, 'src/features/story/types/story.types.ts'),
      'StoryReactionType',
    ).sort(),
    parseArray(backendStory, 'ALLOWED_STORY_EMOJIS').sort(),
    'story reaction wire values',
  )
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
