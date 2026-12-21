/**
 * Pure text-formatting helpers for SmartReport.
 *
 * Rules:
 * - Ordinary personal names: trimmed, single-spaced Title Case that preserves
 *   hyphens (Al-Hassan), apostrophes (O'Brien), Mc/Mac prefixes, and cultural
 *   lowercase particles (al-, ibn, bin, van, de, da) when non-initial.
 * - Abbreviations & codes: trimmed, stripped of invalid characters, UPPERCASE.
 * - Report-card display values: UPPERCASE display-only helper (never mutates stored names).
 */

const LOWERCASE_PARTICLES = new Set([
  'bin',
  'bint',
  'ibn',
  'de',
  'del',
  'della',
  'di',
  'da',
  'van',
  'von',
  'den',
  'der',
  'la',
  'le',
  'du',
]);

function capitalizeSegment(segment: string): string {
  if (!segment) return '';
  // Preserve short dotted initials such as "a.b." -> "A.B."
  if (/^[a-zA-Z]\.([a-zA-Z]\.)*$/.test(segment)) {
    return segment.toUpperCase();
  }
  // Preserve McX / MacX patterns when already mixed-case (e.g. McDonald)
  if (/^Mc[A-Z]/.test(segment) && /[a-z]/.test(segment.slice(2))) {
    return segment;
  }
  // Preserve intentional Arabic/Hausa/Nigerian hyphenated prefixes (e.g. Al-Hassan, Abdur-Rahman)
  if (segment.includes('-')) {
    return segment
      .split('-')
      .map((part, idx) => {
        if (!part) return '';
        const lower = part.toLowerCase();
        if (idx > 0 && lower === 'al') return 'al';
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join('-');
  }
  // Preserve apostrophe names (e.g. O'Connor, D'Angelo, Ma'aji)
  if (segment.includes("'")) {
    return segment
      .split("'")
      .map((part, idx) => {
        if (!part) return '';
        const lower = part.toLowerCase();
        if (idx === 0 && part.length <= 2) {
          return lower.toUpperCase();
        }
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join("'");
  }
  const lower = segment.toLowerCase();
  if (lower.startsWith('mc') && lower.length > 3 && /^[a-z]+$/.test(lower)) {
    // Only auto-capitalize well-known Mc pattern if user typed all-lower or all-upper
    if (segment === lower || segment === segment.toUpperCase()) {
      return `Mc${lower.charAt(2).toUpperCase()}${lower.slice(3)}`;
    }
  }
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Formats an ordinary personal name into clean Title Case.
 * Example: "isyaku Ibrahim TOFA" -> "Isyaku Ibrahim Tofa"
 * Example: "  al-hassan   musa  " -> "Al-Hassan Musa"
 * Example: "maryam o'connor" -> "Maryam O'Connor"
 */
export function formatPersonName(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  return collapsed
    .split(' ')
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && LOWERCASE_PARTICLES.has(lower)) {
        return lower;
      }
      return capitalizeSegment(word);
    })
    .join(' ');
}

/**
 * Normalizes abbreviation / code fields strictly to UPPERCASE.
 * Example: "eng" -> "ENG", "sci-m1" -> "SCI-M1", "ss1" -> "SS1"
 */
export function formatCodeUppercase(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9_-]/g, '');
}

/**
 * Display-only uppercase helper for official Report Card outputs.
 * Never mutates the original stored personal or school name.
 */
export function formatReportCardUpper(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Computes sequential serial number (1-indexed) across sorted/filtered/paginated rows.
 */
export function getSerialNumber(page: number, pageSize: number, rowIndex: number): number {
  const safePage = Math.max(0, page);
  const safeSize = Math.max(1, pageSize);
  return safePage * safeSize + rowIndex + 1;
}
