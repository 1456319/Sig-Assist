/**
 * Ordinary preview token semantics from FrameworkLTC 3.3.363 TranslateSigService
 * (pinned artifact/method tokens in the research contract). This is a local
 * expansion with supplied code rows, not a live or structured Framework preview.
 */
const TRAILING_PUNCTUATION = new Set('`~!@#$%^&*()_-=+\\|}{[];:\'"<>,.?/');

/** Preserve row order: the vendor selects the first case-insensitive ID match. */
export function createOrdinarySigExpander(rows: Iterable<readonly [string, string]>): (input: string) => string {
  const codes = new Map<string, string>();
  for (const [code, display] of rows) {
    const key = code.toUpperCase();
    if (!codes.has(key)) codes.set(key, display);
  }
  return input => input.replace(/[^ \r\n\t]+/g, token => {
    let end = token.length;
    // Strip only trailing ASCII punctuation, never a leading/internal character
    // or the final character. Dotted literal forms keep their internal dots.
    while (end > 1 && TRAILING_PUNCTUATION.has(token[end - 1])) end--;
    const code = token.slice(0, end);
    return (codes.get(code.toUpperCase()) ?? code) + token.slice(end);
  });
}
