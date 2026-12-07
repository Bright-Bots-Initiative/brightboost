// Percent-decoding rounds checked before a value is rejected as over-encoded.
const MAX_DECODE_PASSES = 3;

// Browsers read "\" as "/" and drop tab/newline, so "/\host" and "/\t/host"
// both become "//host" (another origin).
// eslint-disable-next-line no-control-regex
const BACKSLASH_OR_CONTROL = /[\\\u0000-\u001F\u007F]/;

/** One leading "/" that the browser cannot reinterpret as "//host". */
function isPlainPath(value: string): boolean {
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !BACKSLASH_OR_CONTROL.test(value)
  );
}

/**
 * Return `value` as a same-origin path ("/path?query#hash"), or `undefined`
 * when it could leave the app: absolute or protocol-relative URLs, schemes
 * such as `javascript:`, backslashes, whitespace or control characters, and
 * their percent-encoded (including double-encoded) forms.
 */
export function safeRedirectPath(
  value: string | null | undefined,
  origin: string = window.location.origin,
): string | undefined {
  if (!value || /\s/.test(value)) return undefined;

  let decoded = value;
  for (let pass = 0; ; pass++) {
    if (!isPlainPath(decoded)) return undefined;
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return undefined;
    }
    if (next === decoded) break;
    if (pass === MAX_DECODE_PASSES) return undefined;
    decoded = next;
  }

  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return undefined;
  }
  if (url.origin !== origin) return undefined;

  // Dot segments can collapse into "//host" ("/.//host"), so check the
  // normalized result as well as the input.
  const path = url.pathname + url.search + url.hash;
  return isPlainPath(path) ? path : undefined;
}
