// API fields are sometimes a plain value and sometimes a relation object
// ({ id, name }). Rendering an object inside <Text> crashes React Native,
// so always go through this helper for display.
export const labelOf = (value, fallback = '') => {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') {
    return value.name || value.title || value.document_name || value.label || fallback;
  }
  return String(value);
};

// Hermes cannot parse "YYYY-MM-DD HH:mm:ss" (space separator), so normalise first.
export const parseDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  // Date-only "YYYY-MM-DD" is a calendar date, not UTC midnight (which shows as
  // 03:00 in Riyadh, or the previous day west of UTC).
  const dateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  const isoLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? str.replace(' ', 'T') : str;
  const date = new Date(isoLike);
  return Number.isNaN(date.getTime()) ? null : date;
};

const pad = (n) => String(n).padStart(2, '0');

// Local date/time (not UTC), so a bill made at 01:00 in Riyadh shows today's date.
export const formatLocalDate = (value) => {
  const d = parseDate(value);
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';
};

export const formatLocalTime = (value) => {
  const d = parseDate(value);
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
};

// The id of a relation that may be given as an id or as an object.
export const idOf = (...candidates) => {
  for (const c of candidates) {
    if (c === null || c === undefined || c === '') continue;
    if (typeof c === 'object') {
      if (c.id !== undefined && c.id !== null && c.id !== '') return c.id;
      continue;
    }
    return c;
  }
  return '';
};
