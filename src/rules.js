// Deterministic rule checks, done entirely in code. The model never runs these.
import { wallToInstant, parseHhMm, isValidZone } from './tz.js';

const MIN_OVERLAP_MINUTES = 60;
const INDUCTION_VALIDITY_DAYS = 365;
const DAY_MS = 86400000;

function daysBetween(fromIso, toIso) {
  return Math.floor((toIso - fromIso) / DAY_MS);
}

function dateOnly(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1
      || d.getUTCDate() !== Number(m[3])) return null;
  return d;
}

export function ageOn(dob, asOf) {
  const d = dateOnly(dob);
  if (!d) return null;
  let age = asOf.getUTCFullYear() - d.getUTCFullYear();
  const before = (asOf.getUTCMonth() < d.getUTCMonth())
    || (asOf.getUTCMonth() === d.getUTCMonth() && asOf.getUTCDate() < d.getUTCDate());
  if (before) age--;
  return age;
}

/**
 * Run every rule for one application against the areas in `areasDoc`.
 * Returns rows: {application_id, area_id, check, result, detail}
 * result is 'pass' | 'fail' | 'unclear'.
 */
export function checkApplication(app, areasDoc) {
  const asOf = dateOnly(areasDoc.as_of);
  const slotTz = areasDoc.slot_timezone;
  const areasById = new Map(areasDoc.areas.map((a) => [a.area_id, a]));
  const dobAge = ageOn(app.applicant?.date_of_birth, asOf);
  const rows = [];

  const push = (area_id, check, result, detail) =>
    rows.push({ application_id: app.application_id, area_id, check, result, detail });

  for (const rawAreaId of app.requested_areas) {
    const areaId = typeof rawAreaId === 'string' ? rawAreaId.trim() : '';
    const area = areasById.get(areaId);

    // --- area_open ---
    if (!area) {
      push(areaId || '(empty)', 'area_open', 'unclear',
        `unknown area "${areaId}" - not in areas.json`);
      continue;
    }
    if (area.status !== 'open') {
      const until = area.closed_until ? ` until ${area.closed_until}` : '';
      push(areaId, 'area_open', 'fail',
        `area is ${area.status || 'not open'}${until}${area.note ? ` (${area.note})` : ''}`);
      continue;
    }
    push(areaId, 'area_open', 'pass', 'area is open');

    // --- age (includes guardian requirement) ---
    if (dobAge == null) {
      const stated = app.applicant?.stated_age;
      if (typeof stated === 'number' && stated >= area.min_age && stated >= (area.guardian_below ?? 0)) {
        push(areaId, 'age', 'unclear',
          `date_of_birth unusable; stated_age ${stated} is above limits but is not verified`);
      } else {
        push(areaId, 'age', 'unclear',
          `date_of_birth unusable${typeof stated === 'number' ? ` (stated_age ${stated})` : ''}`);
      }
    } else if (dobAge < area.min_age) {
      push(areaId, 'age', 'fail',
        `age ${dobAge} is below the area minimum of ${area.min_age}`);
    } else if (dobAge < (area.guardian_below ?? 0)) {
      const g = app.guardian;
      if (g && typeof g.name === 'string' && g.name.trim() !== '') {
        push(areaId, 'age', 'pass',
          `age ${dobAge}; guardian on record (${g.name.trim()}) as required below ${area.guardian_below}`);
      } else {
        push(areaId, 'age', 'fail',
          `age ${dobAge} is below ${area.guardian_below} and no named guardian is on record`);
      }
    } else {
      push(areaId, 'age', 'pass', `age ${dobAge} meets minimum ${area.min_age}`);
    }

    // --- induction ---
    const needed = area.induction;
    const inductions = Array.isArray(app.inductions) ? app.inductions : [];
    const valid = inductions.find((ind) => {
      if (ind?.induction !== needed) return false;
      const done = dateOnly(ind?.completed_on);
      if (!done) return false;
      const ageDays = daysBetween(done, asOf);
      return ageDays >= 0 && ageDays <= INDUCTION_VALIDITY_DAYS;
    });
    if (valid) {
      push(areaId, 'induction', 'pass',
        `valid ${needed} completed ${valid.completed_on} (within 12 months)`);
    } else {
      const done = inductions.filter((i) => i?.induction === needed && dateOnly(i?.completed_on));
      if (done.length > 0) {
        const d = done.map((x) => x.completed_on).join(', ');
        push(areaId, 'induction', 'fail',
          `${needed} on record (${d}) but older than 12 months - renewal needed`);
      } else {
        push(areaId, 'induction', 'fail', `${needed} not on record - induction must be booked`);
      }
    }

    // --- availability ---
    const av = app.availability || {};
    const tz = typeof av.timezone === 'string' && av.timezone.trim() !== '' ? av.timezone.trim() : null;
    const windows = Array.isArray(av.windows) ? av.windows : [];
    if (!tz || !isValidZone(tz)) {
      push(areaId, 'availability', 'unclear',
        tz ? `unrecognised timezone "${tz}"` : 'no availability timezone given');
      continue;
    }
    if (windows.length === 0) {
      push(areaId, 'availability', 'unclear', 'no availability windows given');
      continue;
    }
    let bestOverlap = -1;
    let bestPair = null;
    let windowTrouble = false;
    for (const w of windows) {
      if (!w || typeof w !== 'object') { windowTrouble = true; continue; }
      const start = wallToInstant(w.day, w.from, tz);
      const toMins = parseHhMm(w.to);
      const fromMins = parseHhMm(w.from);
      if (start == null || toMins == null || fromMins == null || toMins <= fromMins) {
        windowTrouble = true; continue; // overnight/malformed windows cannot be interpreted
      }
      const dayStart = start - fromMins * 60000;
      const wEnd = dayStart + toMins * 60000;
      for (const [sDay, sFrom, sTo] of area.open_slots || []) {
        const sStart = wallToInstant(sDay, sFrom, slotTz);
        const sFromMins = parseHhMm(sFrom);
        const sToMins = parseHhMm(sTo);
        if (sStart == null || sFromMins == null || sToMins == null) continue;
        const sEnd = sStart - sFromMins * 60000 + sToMins * 60000;
        const overlap = (Math.min(wEnd, sEnd) - Math.max(start, sStart)) / 60000;
        if (overlap > bestOverlap) { bestOverlap = overlap; bestPair = `${w.day} ${w.from}-${w.to} vs ${sDay} ${sFrom}-${sTo}`; }
      }
    }
    if (!windowTrouble) {
      if (bestOverlap >= MIN_OVERLAP_MINUTES) {
        push(areaId, 'availability', 'pass',
          `best overlap ${Math.floor(bestOverlap)} min (${bestPair})`);
      } else if (bestOverlap >= 0) {
        push(areaId, 'availability', 'fail',
          `best overlap only ${Math.floor(bestOverlap)} min, needs ${MIN_OVERLAP_MINUTES}`);
      } else {
        push(areaId, 'availability', 'fail',
          'availability windows do not fall on any open slot for this area');
      }
    } else if (bestOverlap >= MIN_OVERLAP_MINUTES) {
      push(areaId, 'availability', 'pass',
        `best overlap ${Math.floor(bestOverlap)} min (${bestPair}); some other windows unparseable`);
    } else {
      push(areaId, 'availability', 'unclear',
        'availability windows could not be interpreted');
    }
  }
  return rows;
}
