/**
 * Capitalizes each word in a name (Title Case)
 * Example: "ronak virja" -> "Ronak Virja", "DEEP BHIMANI" -> "Deep Bhimani"
 */
const capitalizeName = (name) => {
  if (!name || typeof name !== 'string') return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b\w+/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
};

/**
 * Normalizes a date to YYYY-MM-DD
 */
const normalizeDateToISO = (dateValue) => {
  if (!dateValue) return '';
  const str = String(dateValue).trim();
  const dmyMatch = str.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${y}-${m}-${d}`;
  }
  const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
  }
  const d = new Date(dateValue);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return str;
};

/**
 * Normalizes a time to 24-hour HH:mm
 */
const normalizeTimeTo24h = (timeValue) => {
  if (!timeValue) return '';
  const str = String(timeValue).trim();
  const match12 = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let hours = parseInt(match12[1], 10);
    const minutes = match12[2];
    const ampm = match12[3].toUpperCase();
    if (ampm === 'PM' && hours < 12) hours += 12;
    if (ampm === 'AM' && hours === 12) hours = 0;
    return `${String(hours).padStart(2, '0')}:${minutes}`;
  }
  const match24 = str.match(/^(\d{1,2}):(\d{2})/);
  if (match24) {
    const hours = String(parseInt(match24[1], 10)).padStart(2, '0');
    return `${hours}:${match24[2]}`;
  }
  return str;
};

/**
 * Compares two entries from latest to oldest:
 * 1. Normalized Date descending (YYYY-MM-DD)
 * 2. Normalized Time descending (HH:mm)
 * 3. createdAt descending (newly created entries always first)
 * 4. _id descending (MongoDB ObjectId contains creation timestamp)
 */
const compareEntriesLatestFirst = (a, b) => {
  const dateA = normalizeDateToISO(a?.date);
  const dateB = normalizeDateToISO(b?.date);
  if (dateA !== dateB) return (dateB || '').localeCompare(dateA || '');

  const timeA = normalizeTimeTo24h(a?.time);
  const timeB = normalizeTimeTo24h(b?.time);
  if (timeA !== timeB) return (timeB || '').localeCompare(timeA || '');

  const createdA = a?.createdAt ? new Date(a.createdAt).getTime() : 0;
  const createdB = b?.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (createdA !== createdB) return createdB - createdA;

  return String(b?._id || '').localeCompare(String(a?._id || ''));
};

module.exports = {
  capitalizeName,
  normalizeDateToISO,
  normalizeTimeTo24h,
  compareEntriesLatestFirst,
};
