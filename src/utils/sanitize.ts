const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g;
const HTML_TAGS_RE = /<[^<>]*>/g;
const UPI_VPA_RE = /^[a-zA-Z0-9._-]{2,128}@[a-zA-Z0-9]{2,64}$/;

/**
 * Strip control characters, HTML/script tags, and excess whitespace from user-supplied text.
 */
export function sanitizeUserText(raw: string, maxLength = 160): string {
  if (!raw) return '';
  return raw
    .normalize('NFKC')
    .replace(CONTROL_CHARS_RE, '')
    .replace(HTML_TAGS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validate and normalize UPI VPA format so arbitrary schemes or scripts cannot enter upi:// intents.
 */
export function sanitizeUpiVpa(raw: string): string | undefined {
  const cleaned = sanitizeUserText(raw, 256).replace(/\s+/g, '');
  if (!cleaned || cleaned.length > 193) return undefined;
  return UPI_VPA_RE.test(cleaned) ? cleaned : undefined;
}

/**
 * Neutralize CSV spreadsheet formula injection (=, +, -, @, tab, CR, LF, or leading whitespace formulas) on export.
 */
export function sanitizeCsvCell(value: string): string {
  const s = String(value ?? '').replace(CONTROL_CHARS_RE, '');
  if (/^(?:[\s\u00A0]*[=+\-@]|[\t\r\n])/.test(s)) {
    return `'${s}`;
  }
  return s;
}
