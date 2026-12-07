// Line-level validation. A usable application needs:
//   - a unique, non-empty application_id
//   - an applicant name
//   - at least one contact method (email or phone)
//   - at least one requested area (unknown areas are allowed here;
//     they surface later as an unclear/fail area_open rule check)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(e) {
  return typeof e === 'string' ? e.trim().toLowerCase() : '';
}

export function normalizePhone(p) {
  if (typeof p !== 'string') return '';
  return p.replace(/[^0-9]/g, '').replace(/^0+/, (m) => (m.length >= 10 ? m.slice(-10) : m));
}

export function applicantKey(app) {
  const email = normalizeEmail(app?.applicant?.email);
  if (email) return `email:${email}`;
  const phone = normalizePhone(app?.applicant?.phone);
  if (phone) return `phone:${phone}`;
  return `name:${(app?.applicant?.name || '').trim().toLowerCase()}`;
}

export function validateLine(obj, lineNo, seenIds) {
  const reject = (reason) => ({ ok: false, line: lineNo, id: obj?.application_id ?? '', reason });

  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) {
    return reject('not a JSON object');
  }
  if (typeof obj.application_id !== 'string' || obj.application_id.trim() === '') {
    return reject('missing application_id');
  }
  if (seenIds.has(obj.application_id)) {
    return reject(`duplicate application_id (first seen on an earlier line)`);
  }
  const name = obj.applicant?.name;
  if (typeof name !== 'string' || name.trim() === '') return reject('missing applicant name');

  const emailOk = EMAIL_RE.test(normalizeEmail(obj.applicant?.email));
  const phoneOk = normalizePhone(obj.applicant?.phone).length >= 7;
  if (!emailOk && !phoneOk) return reject('no usable email or phone');

  if (!Array.isArray(obj.requested_areas) || obj.requested_areas.length === 0) {
    return reject('no requested areas');
  }
  return { ok: true, app: obj };
}
