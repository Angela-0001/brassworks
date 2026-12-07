// Deterministic offline drafter. Also the fallback when no model is reachable.
// Tags must come from the allowed list; every evidence quote is an exact
// substring of the field it cites.

import { ALLOWED_TAGS, tagHits } from './keywords.js';

export { ALLOWED_TAGS };

function firstSentence(text, max = 160) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const m = s.match(/^[^.!?]*[.!?]/);
  let out = m ? m[0] : s;
  if (out.length > max) out = `${out.slice(0, max).trimEnd()}...`;
  return out;
}

function exactQuote(app, field, needle) {
  const value = field === 'experience' ? app.experience
    : field === 'project_idea' ? app.project_idea
      : field === 'availability.notes' ? app.availability?.notes
        : null;
  const text = String(value || '');
  const i = text.toLowerCase().indexOf(String(needle || '').toLowerCase().trim());
  if (i === -1 || !needle) return null;
  return { field, quote: text.slice(i, i + String(needle).length) };
}

/**
 * Draft a note from the application plus its rule-check rows.
 * checks: rows from rules.checkApplication for this application.
 */
export function draftOffline(app, checks) {
  const texts = [app.experience, app.project_idea, app.availability?.notes];
  const tagSet = new Set();
  for (const t of texts) for (const tag of tagHits(t)) tagSet.add(tag);

  const byArea = new Map();
  for (const c of checks) {
    if (!byArea.has(c.area_id)) byArea.set(c.area_id, []);
    byArea.get(c.area_id).push(c);
  }

  const suggested_areas = [];
  const reviewReasons = [];
  const questions = [];

  // Sensitive disclosures a person must read, whatever the rules say.
  const sensitive = /criminal record|convict|police|probation|medication|epilep|asthma|allerg|pregnan|disab|injur|hospital|hearing|mobility|mental health/i;
  const allText = [app.experience, app.project_idea, app.availability?.notes,
    app.availability?.windows?.notes].filter(Boolean).join(' ');
  if (sensitive.test(allText)) {
    reviewReasons.push('sensitive disclosure in the text - a person must read it');
    questions.push('A disclosure is mentioned in the text; read the original application before deciding.');
  }

  for (const [areaId, rows] of byArea) {
    const open = rows.find((r) => r.check === 'area_open');
    if (!open || open.result !== 'pass') continue;
    const fails = rows.filter((r) => r.result === 'fail');
    const unclears = rows.filter((r) => r.result === 'unclear');
    if (fails.length === 0) {
      suggested_areas.push({
        area_id: areaId,
        reason: unclears.length
          ? `all checks pass or are unclear; open issues: ${unclears.map((u) => u.check).join(', ')}`
          : 'all rule checks pass',
      });
    } else {
      suggested_areas.push({
        area_id: areaId,
        reason: `blocked on: ${fails.map((f) => `${f.check} (${f.detail})`).join('; ')}`,
      });
    }
    for (const f of fails) {
      if (f.check === 'age') questions.push(`${areaId}: age/guardian issue - ${f.detail}`);
      if (f.check === 'induction') questions.push(`${areaId}: induction needed - ${f.detail}`);
      if (f.check === 'availability') questions.push(`${areaId}: availability does not reach an open slot - ${f.detail}`);
    }
  }

  const closed = checks.filter((c) => c.check === 'area_open' && c.result === 'fail');
  const unknown = checks.filter((c) => c.check === 'area_open' && c.result === 'unclear');
  if (closed.length) reviewReasons.push(`requested closed area: ${[...new Set(closed.map((c) => c.area_id))].join(', ')}`);
  if (unknown.length) reviewReasons.push(`requested unknown area: ${[...new Set(unknown.map((c) => c.area_id))].join(', ')}`);

  const ageUnclear = checks.filter((c) => c.check === 'age' && c.result === 'unclear');
  if (ageUnclear.length) reviewReasons.push('age could not be verified from date_of_birth');

  const ageFail = checks.filter((c) => c.check === 'age' && c.result === 'fail');
  if (ageFail.length) reviewReasons.push('age/guardian requirement not met - staff must decide');

  const availFail = checks.filter((c) => c.check === 'availability' && c.result === 'fail');
  if (availFail.length) reviewReasons.push('availability does not reach an open slot - staff must resolve');

  const statedAge = app.applicant?.stated_age;
  const years = (app.applicant?.date_of_birth || '').slice(0, 4);
  if (typeof statedAge === 'number' && /^\d{4}/.test(app.applicant?.date_of_birth || '')
      && 2026 - Number(years) - statedAge > 1) {
    reviewReasons.push(`stated_age (${statedAge}) disagrees with date_of_birth`);
  }

  const availUnclear = checks.filter((c) => c.check === 'availability' && c.result === 'unclear');
  if (availUnclear.length) reviewReasons.push('availability unclear (missing timezone or windows)');

  const evidence = [];
  const expQuote = firstSentence(app.experience);
  const projQuote = firstSentence(app.project_idea);
  if (expQuote) evidence.push({ field: 'experience', quote: expQuote });
  if (projQuote) evidence.push({ field: 'project_idea', quote: projQuote });

  const name = app.applicant?.name || 'applicant';
  const openAreas = suggested_areas.filter((s) => s.reason === 'all rule checks pass').map((s) => s.area_id);
  const blocked = suggested_areas.filter((s) => s.reason !== 'all rule checks pass');
  let summary = `${name} asks for ${app.requested_areas.join(', ')}. `;
  summary += expQuote || projQuote
    ? `${expQuote ? `Experience: ${expQuote}` : `Plan: ${projQuote}`}`
    : 'No experience or project text was given.';
  if (openAreas.length) summary += ` ${openAreas.join(', ')} look ready to book.`;
  if (blocked.length) summary += ` ${blocked.map((b) => b.area_id).join(', ')} need attention first.`;
  if (!expQuote && !projQuote) reviewReasons.push('no experience or project text given');

  // A missing induction is routine for new applicants (the normal decision is
  // "book an induction"), so it does not by itself set needs_review.
  const needsReview = reviewReasons.length > 0
    || unknown.length > 0
    || closed.length > 0
    || availFail.length > 0
    || ageFail.length > 0
    || ageUnclear.length > 0
    || availUnclear.length > 0
    || suggested_areas.length === 0;

  return {
    application_id: app.application_id,
    tags: ALLOWED_TAGS.filter((t) => tagSet.has(t)),
    summary,
    suggested_areas,
    evidence,
    questions_for_staff: questions,
    needs_review: Boolean(needsReview),
    review_reasons: reviewReasons,
    drafted_by: 'offline',
    model: '',
  };
}

export { exactQuote, firstSentence, ALLOWED_TAGS as TAGS };
