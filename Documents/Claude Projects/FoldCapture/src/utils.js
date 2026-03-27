/**
 * URL validation and helper utilities
 */

/**
 * Validates that the input is a proper HTTP/HTTPS URL
 * @param {string} input
 * @returns {{ valid: boolean, url: string|null, error: string|null }}
 */
export function validateURL(input) {
  if (!input || typeof input !== 'string') {
    return { valid: false, url: null, error: 'URL is required.' };
  }

  const trimmed = input.trim();

  // Auto-prepend https:// if scheme is missing
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { valid: false, url: null, error: 'Only HTTP and HTTPS URLs are supported.' };
    }
    if (!parsed.hostname || parsed.hostname.length < 2) {
      return { valid: false, url: null, error: 'Invalid hostname in URL.' };
    }
    return { valid: true, url: parsed.href, error: null };
  } catch {
    return { valid: false, url: null, error: `Invalid URL: "${trimmed}"` };
  }
}

/**
 * Converts a URL to a safe filesystem folder name
 * e.g. https://example.com/path → example_com_path
 * @param {string} url
 * @returns {string}
 */
export function urlToFolderName(url) {
  const parsed = new URL(url);
  const base = (parsed.hostname + parsed.pathname)
    .replace(/^www\./, '')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return base || 'unknown_site';
}

/**
 * Pads a number to two digits with a leading zero
 * @param {number} n
 * @returns {string}
 */
export function pad(n) {
  return String(n).padStart(2, '0');
}

/**
 * Sleeps for the given number of milliseconds
 * @param {number} ms
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Formats elapsed milliseconds as a human-readable string
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  const s = (ms / 1000).toFixed(1);
  return `${s}s`;
}
