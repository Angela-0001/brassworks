// Wall-clock time zone helpers built on Intl (Node has no Temporal yet).
// We anchor a weekday to a fixed reference week and convert a wall time
// in an IANA zone to an absolute UTC instant, so applicant windows and
// area slots can be compared no matter which zone each is in.

// Reference week: Monday 2026-11-30 .. Sunday 2026-12-06 (UTC dates).
const REF_WEEK_MONDAY = Date.UTC(2026, 10, 30); // 2026-11-30 is a Monday
const DAY_MS = 86400000;

// Get the UTC offset (ms) of a timeZone at a given instant.
function zoneOffsetMs(timeZone, instant) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(new Date(instant));
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'),
    get('hour') % 24, get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

function isValidZone(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; }
  catch { return false; }
}

const DAY_INDEX = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

function parseHhMm(t) {
  if (typeof t !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

/**
 * Convert a weekday + wall-clock time in `timeZone` to a UTC instant
 * during the reference week. Returns null if anything is unparseable.
 */
export function wallToInstant(day, time, timeZone) {
  const dayIdx = DAY_INDEX[day];
  const mins = parseHhMm(time);
  if (dayIdx === undefined || mins === null) return null;
  if (!isValidZone(timeZone)) return null;
  const naive = REF_WEEK_MONDAY + dayIdx * DAY_MS + mins * 60000; // treat as UTC
  // Solve for instant whose wall time in `timeZone` equals the naive wall time.
  let instant = naive - zoneOffsetMs(timeZone, naive);
  instant = naive - zoneOffsetMs(timeZone, instant); // second pass settles DST edges
  return instant;
}

export const validDays = Object.keys(DAY_INDEX);
export { isValidZone, parseHhMm, DAY_INDEX };
