import DOMPurify from 'isomorphic-dompurify';

/**
 * Strips any HTML/script content from user-supplied free-text fields.
 * Defense-in-depth on top of Zod validation and Mongoose schema typing —
 * this specifically guards fields that later get rendered in the admin
 * panel (fullName, propertyInterest, budgetRange, UTM strings) against
 * stored XSS.
 */
export function sanitizeText(input: string): string {
  return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
}

/**
 * Recursively strips Mongo operator keys ($gt, $where, etc.) and dotted
 * paths from an arbitrary object, preventing NoSQL injection via crafted
 * JSON bodies (e.g. { "email": { "$gt": "" } }). Run this on the parsed
 * request body BEFORE it ever reaches Zod or Mongoose.
 */
export function stripMongoOperators<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripMongoOperators(item)) as unknown as T;
  }

  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue; // drop dangerous keys entirely
      }
      result[key] = stripMongoOperators(val);
    }
    return result as T;
  }

  return value;
}

/** Normalizes a phone number to E.164-friendly form before validation. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/[^\d]/g, '');
  return hasPlus ? `+${digitsOnly}` : digitsOnly;
}

/** Deep-sanitizes every string field in a flat/shallow object using sanitizeText. */
export function sanitizeObjectStrings<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      result[key] = sanitizeText(value);
    } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = sanitizeObjectStrings(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}
