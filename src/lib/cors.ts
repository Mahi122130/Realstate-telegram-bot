/**
 * Explicit-allowlist CORS handling for the public lead-capture endpoint.
 * We do NOT reflect arbitrary Origin headers — only origins present in
 * ALLOWED_ORIGINS (comma-separated env var) receive a CORS-enabling
 * response; everyone else gets a response with no CORS headers, which
 * browsers will block client-side.
 */

function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS ?? '';
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function resolveCorsHeaders(requestOrigin: string | null): HeadersInit {
  const allowed = getAllowedOrigins();

  if (!requestOrigin || !allowed.includes(requestOrigin)) {
    return {};
  }

  return {
    'Access-Control-Allow-Origin': requestOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}
