const MAX_LENGTH = 120;

export function metaDescription(
  text: string | null | undefined,
  fallback: string
): string {
  const flattened = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!flattened) return fallback;

  const graphemes = Array.from(
    new Intl.Segmenter().segment(flattened),
    ({ segment }) => segment
  );
  if (graphemes.length <= MAX_LENGTH) return flattened;

  return `${graphemes
    .slice(0, MAX_LENGTH - 1)
    .join('')
    .trimEnd()}…`;
}
