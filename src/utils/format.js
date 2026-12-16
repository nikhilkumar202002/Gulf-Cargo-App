export const labelOf = (value, fallback = '') => {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') {
    return value.name || value.title || value.document_name || value.label || fallback;
  }
  return String(value);
};

export const parseDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  const dateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  const isoLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? str.replace(' ', 'T') : str;
  const date = new Date(isoLike);
  return Number.isNaN(date.getTime()) ? null : date;
};

const pad = (n) => String(n).padStart(2, '0');

export const formatLocalDate = (value) => {
  const d = parseDate(value);
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';
};

export const formatLocalTime = (value) => {
  const d = parseDate(value);
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
};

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
