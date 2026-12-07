// LLM drafter: any OpenAI-compatible chat completions endpoint, configured
// only through LLM_BASE_URL / LLM_MODEL / LLM_API_KEY. The model only drafts
// a note; it never sees or performs the rule checks' verdicts except as
// read-only input, and its evidence quotes are verified to be exact
// substrings before we keep them.

import OpenAI from 'openai';
import { draftOffline, ALLOWED_TAGS } from './offline.js';

function buildPrompt(app, checks) {
  const checkDigest = checks.map((c) => `${c.area_id}/${c.check}=${c.result}: ${c.detail}`);
  const fields = {
    application_id: app.application_id,
    applicant: {
      name: app.applicant?.name,
      date_of_birth: app.applicant?.date_of_birth,
      stated_age: app.applicant?.stated_age,
    },
    guardian: app.guardian ? { name: app.guardian.name, relationship: app.guardian.relationship } : null,
    requested_areas: app.requested_areas,
    availability: app.availability,
    experience: app.experience,
    project_idea: app.project_idea,
    inductions: app.inductions,
    rule_results: checkDigest,
  };
  return [
    'You draft a short review note for a staff member at a community makerspace.',
    'A staff member, not you, makes every decision about the applicant. Never approve or reject anyone.',
    '',
    'APPLICATION AND RULE RESULTS (JSON):',
    JSON.stringify(fields, null, 2),
    '',
    'Reply with a single JSON object, no markdown, with exactly these keys:',
    '{"tags": array of tags from exactly this list: ' + JSON.stringify(ALLOWED_TAGS) + ',',
    ' "summary": one or two sentences for the reviewer, neutral tone, no decision;',
    ' "suggested_areas": [{"area_id": one of the requested_areas, "reason": "why this area suits them, or what blocks it"}],',
    ' "evidence": [{"field": "experience" or "project_idea", "quote": "EXACT words copied from that field"}],',
    ' "questions_for_staff": array of specific questions a reviewer should ask, possibly empty,',
    ' "needs_review": true if a person must look closely before booking, false otherwise,',
    ' "review_reasons": array of short reasons when needs_review is true}',
    '',
    'Every quote must be copied character-for-character from the experience or project_idea field.',
    'Use the rule_results to decide needs_review: any unclear or failed check means true.',
  ].join('\n');
}

function clampDraft(parsed, app, checks, fallback) {
  const out = fallback; // start from the deterministic draft for structure
  if (!parsed || typeof parsed !== 'object') return { ...fallback, drafted_by: 'llm' };

  const tags = Array.isArray(parsed.tags)
    ? [...new Set(parsed.tags.filter((t) => ALLOWED_TAGS.includes(t)))]
    : fallback.tags;

  let evidence = [];
  if (Array.isArray(parsed.evidence)) {
    for (const e of parsed.evidence) {
      if (!e || typeof e.field !== 'string' || typeof e.quote !== 'string') continue;
      if (e.field !== 'experience' && e.field !== 'project_idea') continue;
      const source = String(app[e.field] || '');
      const i = source.toLowerCase().indexOf(e.quote.trim().toLowerCase());
      if (i !== -1) evidence.push({ field: e.field, quote: source.slice(i, i + e.quote.trim().length) });
    }
  }
  if (evidence.length === 0) evidence = fallback.evidence;

  const suggested = Array.isArray(parsed.suggested_areas)
    ? parsed.suggested_areas
        .filter((s) => s && typeof s === 'object' && app.requested_areas.includes(s.area_id))
        .map((s) => ({ area_id: s.area_id, reason: String(s.reason || '').slice(0, 300) }))
    : [];

  const questions = Array.isArray(parsed.questions_for_staff)
    ? parsed.questions_for_staff.filter((q) => typeof q === 'string').slice(0, 6)
    : [];

  const reviewReasons = Array.isArray(parsed.review_reasons)
    ? parsed.review_reasons.filter((r) => typeof r === 'string').slice(0, 8)
    : [];

  // Deterministic guardrail: any unclear/failed rule check forces review,
  // regardless of what the model said.
  const mustReview = checks.some((c) => c.result !== 'pass');

  return {
    application_id: app.application_id,
    tags: tags.length ? tags : fallback.tags,
    summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim().slice(0, 600) : fallback.summary,
    suggested_areas: suggested.length ? suggested : fallback.suggested_areas,
    evidence,
    questions_for_staff: questions.length ? questions : fallback.questions_for_staff,
    needs_review: mustReview || parsed.needs_review === true,
    review_reasons: mustReview
      ? [...new Set([...reviewReasons, ...fallback.review_reasons])]
      : reviewReasons,
    drafted_by: 'llm',
    model: '',
  };
}

export function createLlmDrafter(config) {
  const { baseUrl, model, apiKey } = config;
  const client = new OpenAI({ baseURL: baseUrl, apiKey, timeout: 60000, maxRetries: 0 });

  async function callWithRetry(params, retries = 4) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await client.chat.completions.create(params);
      } catch (err) {
        const is429 = err.status === 429 || /rate.?limit/i.test(String(err.message));
        if (is429 && attempt < retries) {
          // extract retry-after from header or back off exponentially
          const retryAfter = Number(err.headers?.['retry-after'] || err.headers?.['x-ratelimit-reset-requests'] || 0);
          const delay = retryAfter > 0 ? retryAfter * 1000 : Math.min(2000 * 2 ** attempt, 32000);
          process.stdout.write(`  rate limited, waiting ${(delay/1000).toFixed(0)}s (attempt ${attempt+1})...\n`);
          await new Promise((r) => setTimeout(r, delay));
        } else {
          throw err;
        }
      }
    }
  }

  return {
    model,
    async draft(app, checks) {
      const fallback = draftOffline(app, checks);
      try {
        const res = await callWithRetry({
          model,
          messages: [
            { role: 'system', content: 'You are a careful drafting assistant for a makerspace review desk. Output strict JSON only.' },
            { role: 'user', content: buildPrompt(app, checks) },
          ],
          temperature: 0.2,
          response_format: { type: 'json_object' },
        });
        const raw = res.choices?.[0]?.message?.content || '';
        const parsed = JSON.parse(raw);
        const draft = clampDraft(parsed, app, checks, fallback);
        draft.model = model;
        return draft;
      } catch (err) {
        const draft = { ...fallback, drafted_by: 'offline-fallback' };
        draft.review_reasons = [...new Set([...draft.review_reasons, `model call failed: ${String(err.message || err).slice(0, 120)}`])];
        draft.needs_review = true;
        return draft;
      }
    },
  };
}
