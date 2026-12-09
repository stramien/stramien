/**
 * Scheme checks for URLs the grid puts into the page itself (an `<a href>`, `window.open`, an
 * `<img src>`). The grid sets these through the DOM, so framework URL sanitizers never see
 * them; a `javascript:` URL from row data would run in the app's origin.
 */

/** Schemes a link may always use; relative URLs have none and are allowed too. */
const NAVIGATION_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'mailto', 'tel']);

/**
 * The URL as browsers parse it: leading and trailing control characters and spaces are
 * dropped, and tabs and line breaks anywhere are ignored, so `" java\tscript:"` is a
 * `javascript:` URL.
 */
function cleanUrl(url: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: browsers strip C0 controls
  return url.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '').replace(/[\t\n\r]/g, '');
}

/** The scheme of a URL read by `cleanUrl`, in lower case; `null` for a relative URL. */
function schemeOf(cleaned: string): string | null {
  return /^([a-z][a-z0-9+.-]*):/i.exec(cleaned)?.[1]?.toLowerCase() ?? null;
}

/** A scheme as developers may write it (`'MyApp'`, `'myapp:'`) in its compared form. */
function normalizeScheme(scheme: string): string {
  return scheme.trim().replace(/:$/, '').toLowerCase();
}

/**
 * Whether a URL is safe to navigate to: relative, `http(s)`, `mailto` or `tel`, or one of
 * `extraSchemes` (e.g. `['myapp']` for a custom app protocol; case and a trailing `:` don't
 * matter). Never `javascript:`, `data:` or `vbscript:` unless listed.
 */
export function isSafeNavigationUrl(url: string, extraSchemes?: readonly string[]): boolean {
  const scheme = schemeOf(cleanUrl(url));
  if (scheme === null || NAVIGATION_SCHEMES.has(scheme)) return true;
  return !!extraSchemes?.some((s) => typeof s === 'string' && normalizeScheme(s) === scheme);
}

/** http(s), `data:image/…` and relative URLs; never `javascript:` or other schemes. */
export function isSafeImageUrl(url: string): boolean {
  const cleaned = cleanUrl(url);
  const scheme = schemeOf(cleaned);
  if (scheme === null || scheme === 'http' || scheme === 'https') return true;
  return scheme === 'data' && /^data:image\//i.test(cleaned);
}
