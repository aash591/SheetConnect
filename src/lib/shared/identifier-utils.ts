const SQL_KEYWORDS = [
  'select', 'insert', 'update', 'delete', 'create', 'drop', 'alter',
  'table', 'column', 'index', 'where', 'from', 'join', 'group', 'order',
  'by', 'having', 'limit', 'offset', 'union', 'all', 'as', 'on', 'and',
  'or', 'not', 'null', 'true', 'false', 'default', 'primary', 'key',
  'foreign', 'references', 'constraint', 'unique', 'check', 'case', 'when',
  'then', 'else', 'end', 'if', 'exists', 'in', 'like', 'ilike', 'between',
  'is', 'distinct', 'count', 'sum', 'avg', 'max', 'min', 'cast', 'type'
] as const;

interface SanitizeIdentifierOptions {
  fallbackPrefix: string;
  maxLength?: number;
  uniqueSuffix?: string;
}

function hashIdentifierValue(value: string): string {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = typeof Math.imul === 'function'
      ? Math.imul(hash, 16777619)
      : (hash * 16777619);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normalizeIdentifierBody(value: string): string {
  let cleaned = '';
  let lastWasUnderscore = false;

  for (const char of value) {
    const code = char.charCodeAt(0);
    const isAsciiDigit = code >= 48 && code <= 57;
    const isAsciiLetter = code >= 97 && code <= 122;
    const isUnderscore = char === '_';
    const isControlChar = code < 32 || code === 127;
    const isAsciiPunctuation = code <= 0x7f && !isAsciiDigit && !isAsciiLetter && !isUnderscore;

    if (isControlChar || isAsciiPunctuation) {
      if (!lastWasUnderscore) {
        cleaned += '_';
        lastWasUnderscore = true;
      }
      continue;
    }

    cleaned += char;
    lastWasUnderscore = isUnderscore;
  }

  return cleaned
    .replace(/^[0-9_]+/, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function normalizeSuffix(value: string): string {
  const normalized = value.normalize('NFKC').trim().toLowerCase();
  let cleaned = '';
  let lastWasUnderscore = false;

  for (const char of normalized) {
    const code = char.charCodeAt(0);
    const isAsciiDigit = code >= 48 && code <= 57;
    const isAsciiLetter = code >= 97 && code <= 122;
    const isWhitespace = /\s/.test(char);

    if (isAsciiDigit || isAsciiLetter) {
      cleaned += char;
      lastWasUnderscore = false;
      continue;
    }

    if (isWhitespace && !lastWasUnderscore) {
      cleaned += '_';
      lastWasUnderscore = true;
    }
  }

  const normalizedSuffix = cleaned
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  return normalizedSuffix || hashIdentifierValue(normalized || value);
}

function truncateIdentifier(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  const hashSuffix = `_${hashIdentifierValue(value)}`;
  const prefixLength = Math.max(1, maxLength - hashSuffix.length);
  return `${value.slice(0, prefixLength)}${hashSuffix}`;
}

export function sanitizeIdentifierName(name: string, options: SanitizeIdentifierOptions): string {
  const rawValue = typeof name === 'string' ? name : '';
  const normalized = rawValue.normalize('NFKC').trim().toLowerCase();
  const whitespaceCollapsed = normalized.replace(/\s+/g, '_');

  let identifier = normalizeIdentifierBody(whitespaceCollapsed);
  if (!identifier) {
    identifier = `${options.fallbackPrefix}_${hashIdentifierValue(normalized || options.fallbackPrefix)}`;
  }

  if ((SQL_KEYWORDS as readonly string[]).includes(identifier)) {
    identifier = `${identifier}_${options.fallbackPrefix}`;
  }

  if (options.uniqueSuffix) {
    identifier = `${identifier}_${normalizeSuffix(options.uniqueSuffix)}`;
  }

  return truncateIdentifier(identifier, options.maxLength ?? 63);
}

export function sanitizeTableName(
  name: string,
  options?: { maxLength?: number; uniqueSuffix?: string }
): string {
  return sanitizeIdentifierName(name, {
    fallbackPrefix: 'sheet',
    maxLength: options?.maxLength ?? 63,
    uniqueSuffix: options?.uniqueSuffix,
  });
}

export function sanitizeColumnName(
  name: string,
  options?: { maxLength?: number; uniqueSuffix?: string }
): string {
  return sanitizeIdentifierName(name, {
    fallbackPrefix: 'column',
    maxLength: options?.maxLength ?? 63,
    uniqueSuffix: options?.uniqueSuffix,
  });
}
