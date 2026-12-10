const MGRS_FULL_PATTERN =
  /^(\d{1,2}[C-HJ-NP-X])\s*([A-HJ-NP-Z]{2})\s*(\d+)\s+(\d+)$/i;

const MGRS_COMPACT_PATTERN =
  /^(\d{1,2}[C-HJ-NP-X])\s*([A-HJ-NP-Z]{2})\s*(\d{4,10})$/i;

const EMBEDDED_MGRS_REGEX =
  /\b(\d{1,2}[C-HJ-NP-X])\s*([A-HJ-NP-Z]{2})\s*(\d{3,5}\s+\d{3,5}|\d{6,10})\b/gi;

function maskNumberGroup(digits: string): string {
  const clean = digits.trim();
  if (!clean) return '';
  if (clean.length <= 2) return `${clean}...`;
  return `${clean.slice(0, 2)}...`;
}

/**
 * Masks full MGRS coordinates for the Viewer («Спостерігач») role so only the
 * coarse grid square prefix is shown (e.g. `37T CP 29261 03443` -> `37T CP 29... 03...`).
 */
export function maskMgrsCoordinates(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const normalized = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!normalized) return '';

  const fullMatch = normalized.match(MGRS_FULL_PATTERN);
  if (fullMatch) {
    const [, zone, square, easting, northing] = fullMatch;
    return `${zone} ${square} ${maskNumberGroup(easting)} ${maskNumberGroup(northing)}`;
  }

  const compactMatch = normalized.match(MGRS_COMPACT_PATTERN);
  if (compactMatch) {
    const [, zone, square, digits] = compactMatch;
    const half = Math.floor(digits.length / 2);
    const easting = digits.slice(0, half);
    const northing = digits.slice(half);
    return `${zone} ${square} ${maskNumberGroup(easting)} ${maskNumberGroup(northing)}`;
  }

  // Fallback for non-standard coordinate formats (e.g. decimal lat/lon or free text)
  const maskedDigits = normalized.replace(/\d{3,}/g, (m) => maskNumberGroup(m));
  if (maskedDigits !== normalized) return maskedDigits;

  return normalized.length > 6 ? `${normalized.slice(0, 4)}...` : normalized;
}

/**
 * Masks any embedded MGRS or long coordinate numbers inside free-text event details or notes.
 */
export function maskCoordinatesInText(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  if (!raw) return '';
  let out = raw.replace(EMBEDDED_MGRS_REGEX, (full) => maskMgrsCoordinates(full));
  // Also guard decimal lat/lon coordinates like 48.12345, 37.65432
  out = out.replace(/\b(\d{1,3})\.(\d{3,})\b/g, (_m, deg, frac) => `${deg}.${frac.slice(0, 1)}...`);
  return out;
}
