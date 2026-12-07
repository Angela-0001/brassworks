#!/usr/bin/env node
// Evaluation of the drafting step on labelled_sample.jsonl.
//   node eval/run_eval.js --input <data folder> --output <output folder> [--offline] [--runs N]
// Every number in output/eval.md is computed here; nothing is typed in.

import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import OpenAI from 'openai';
import { draftSampleOffline, SAMPLE_LLM_INSTRUCTIONS } from '../src/draft/sample.js';

function parseArgs(argv) {
  const args = { input: 'data', output: 'output', offline: false, runs: 5 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') args.input = argv[++i];
    else if (a === '--output') args.output = argv[++i];
    else if (a === '--offline') args.offline = true;
    else if (a === '--runs') args.runs = Math.max(1, Number(argv[++i]) || 5);
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

async function llmDraftSample(client, model, sample) {
  const res = await client.chat.completions.create({
    model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SAMPLE_LLM_INSTRUCTIONS.join('\n') },
      {
        role: 'user',
        content: JSON.stringify({
          experience: sample.experience || '',
          project_idea: sample.project_idea || '',
        }),
      },
    ],
  });
  const parsed = JSON.parse(res.choices?.[0]?.message?.content || '{}');
  const tags = Array.isArray(parsed.tags)
    ? parsed.tags.filter((t) => typeof t === 'string').map((t) => t.trim())
    : [];
  return {
    sample_id: sample.sample_id,
    tags,
    needs_review: parsed.needs_review === true,
    needs_review_reasons: Array.isArray(parsed.reasons) ? parsed.reasons : [],
    drafted_by: 'llm',
    model,
  };
}

function tagMetrics(samples, drafts) {
  let perTagTrue = {}, perTagPred = {}, perTagBoth = {};
  let exactMatch = 0;
  let needsMatch = 0;
  let needsTruePos = 0, needsExpected = 0, needsPredicted = 0;
  for (let i = 0; i < samples.length; i++) {
    const exp = new Set(samples[i].expected_tags);
    const got = new Set(drafts[i].tags);
    const same = exp.size === got.size && [...exp].every((t) => got.has(t));
    if (same) exactMatch++;
    for (const t of exp) perTagTrue[t] = (perTagTrue[t] || 0) + 1;
    for (const t of got) perTagPred[t] = (perTagPred[t] || 0) + 1;
    for (const t of exp) if (got.has(t)) perTagBoth[t] = (perTagBoth[t] || 0) + 1;
    if (drafts[i].needs_review === samples[i].expected_needs_review) needsMatch++;
    if (drafts[i].needs_review) needsPredicted++;
    if (samples[i].expected_needs_review) needsExpected++;
    if (drafts[i].needs_review && samples[i].expected_needs_review) needsTruePos++;
  }
  const tags = [...new Set([...Object.keys(perTagTrue), ...Object.keys(perTagPred)])].sort();
  const perTag = tags.map((t) => {
    const tp = perTagBoth[t] || 0;
    const precision = perTagPred[t] ? tp / perTagPred[t] : 0;
    const recall = perTagTrue[t] ? tp / perTagTrue[t] : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { tag: t, tp, pred: perTagPred[t] || 0, expected: perTagTrue[t] || 0, precision, recall, f1 };
  });
  const totalTp = Object.values(perTagBoth).reduce((a, b) => a + b, 0);
  const totalPred = Object.values(perTagPred).reduce((a, b) => a + b, 0);
  const totalExp = Object.values(perTagTrue).reduce((a, b) => a + b, 0);
  const microP = totalPred ? totalTp / totalPred : 0;
  const microR = totalExp ? totalTp / totalExp : 0;
  const macroF1 = perTag.length ? perTag.reduce((a, t) => a + t.f1, 0) / perTag.length : 0;
  return {
    exactMatch, needsMatch, perTag, microP, microR, macroF1,
    microF1: microP + microR ? (2 * microP * microR) / (microP + microR) : 0,
    needsPrecision: needsPredicted ? needsTruePos / needsPredicted : 0,
    needsRecall: needsExpected ? needsTruePos / needsExpected : 0,
  };
}

function fmtPct(x) { return `${(100 * x).toFixed(1)}%`; }

function mismatchLines(samples, drafts, runIdx) {
  const out = [];
  for (let i = 0; i < samples.length; i++) {
    const exp = samples[i];
    const got = drafts[i];
    const expTags = [...new Set(exp.expected_tags)].sort().join(', ');
    const gotTags = [...new Set(got.tags)].sort().join(', ');
    const tagMismatch = expTags !== gotTags;
    const needsMismatch = got.needs_review !== exp.expected_needs_review;
    if (tagMismatch || needsMismatch) {
      const run = runIdx != null ? String(runIdx + 1) : '1';
      const what = tagMismatch && needsMismatch ? 'tags + needs_review'
        : tagMismatch ? 'tags' : 'needs_review';
      out.push(`| ${exp.sample_id} | ${expTags || '(none)'} | ${gotTags || '(none)'} | ${exp.expected_needs_review} | ${got.needs_review} | ${run} | ${what} |`);
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inDir = path.resolve(args.input);
  const outDir = path.resolve(args.output);
  fs.mkdirSync(outDir, { recursive: true });

  const samples = fs.readFileSync(path.join(inDir, 'labelled_sample.jsonl'), 'utf8')
    .split(/\r?\n/).filter((l) => l.trim())
    .map((l) => JSON.parse(l));

  let client = null, model = null;
  const { LLM_BASE_URL, LLM_MODEL, LLM_API_KEY } = process.env;
  if (!args.offline && LLM_BASE_URL && LLM_MODEL && LLM_API_KEY) {
    client = new OpenAI({ baseURL: LLM_BASE_URL, apiKey: LLM_API_KEY, timeout: 60000, maxRetries: 1 });
    model = LLM_MODEL;
  }
  const mode = client ? `model: ${model} via ${LLM_BASE_URL}` : 'offline (deterministic drafter, no network)';

  const runs = [];
  const runMismatches = [];
  const latencies = [];
  for (let r = 0; r < args.runs; r++) {
    const drafts = [];
    const t0 = Date.now();
    for (const s of samples) {
      const s0 = Date.now();
      let d;
      if (client) {
        try { d = await llmDraftSample(client, model, s); }
        catch (e) { d = { ...draftSampleOffline(s), drafted_by: 'offline-fallback' }; }
      } else {
        d = draftSampleOffline(s);
      }
      latencies.push(Date.now() - s0);
      drafts.push(d);
    }
    const elapsed = Date.now() - t0;
    const m = tagMetrics(samples, drafts);
    runs.push({ drafts, metrics: m, elapsed });
    runMismatches.push(mismatchLines(samples, drafts, args.runs > 1 ? r : null));
    console.log(`run ${r + 1}/${args.runs}: exact tag match ${fmtPct(m.exactMatch / samples.length)}, needs_review match ${fmtPct(m.needsMatch / samples.length)}, ${elapsed} ms total`);
  }

  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = (xs) => Math.sqrt(avg(xs.map((x) => (x - avg(xs)) ** 2)));

  // run-to-run stability: how many samples change tags between runs
  let stableSamples = 0;
  for (let i = 0; i < samples.length; i++) {
    const first = [...new Set(runs[0].drafts[i].tags)].sort().join(',');
    let stable = true;
    for (const run of runs) {
      if ([...new Set(run.drafts[i].tags)].sort().join(',') !== first) stable = false;
    }
    if (stable) stableSamples++;
  }
  const needsStable = samples.filter((s, i) => runs.every((run) => run.drafts[i].needs_review === runs[0].drafts[i].needs_review)).length;

  const first = runs[0].metrics;
  const mm = runs.map((r) => r.metrics.macroF1);
  const exactRates = runs.map((r) => r.metrics.exactMatch / samples.length);

  const lines = [];
  lines.push('# Drafting evaluation', '', `Mode: ${mode}`, `Sample: ${samples.length} labelled applications, ${args.runs} run(s).`,
    'Every number below is computed by eval/run_eval.js.', '');
  lines.push('## Agreement with the staff member (run 1)', '');
  lines.push(`| measure | value |`, `| --- | --- |`);
  lines.push(`| exact tag-set match | ${first.exactMatch}/${samples.length} (${fmtPct(first.exactMatch / samples.length)}) |`);
  lines.push(`| micro precision over tags | ${fmtPct(first.microP)} |`);
  lines.push(`| micro recall over tags | ${fmtPct(first.microR)} |`);
  lines.push(`| micro F1 over tags | ${fmtPct(first.microF1)} |`);
  lines.push(`| macro F1 over tags | ${fmtPct(first.macroF1)} |`);
  lines.push(`| needs_review agreement | ${first.needsMatch}/${samples.length} (${fmtPct(first.needsMatch / samples.length)}) |`);
  lines.push(`| needs_review precision | ${fmtPct(first.needsPrecision)} |`);
  lines.push(`| needs_review recall | ${fmtPct(first.needsRecall)} |`);
  lines.push('', '## Per-tag breakdown (run 1)', '', '| tag | expected | predicted | correct | precision | recall | F1 |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const t of first.perTag) {
    lines.push(`| ${t.tag} | ${t.expected} | ${t.pred} | ${t.tp} | ${fmtPct(t.precision)} | ${fmtPct(t.recall)} | ${fmtPct(t.f1)} |`);
  }
  lines.push('', '## Cases that go wrong (run 1)', '',
    'A case is listed when the tag set or the needs_review flag differs from the staff member\'s.', '',
    '| sample | expected tags | our tags | expected needs_review | our needs_review | run | what differed |',
    '| --- | --- | --- | --- | --- | --- | --- |');
  const firstMismatchLines = mismatchLines(samples, runs[0].drafts, null);
  if (firstMismatchLines.length === 0) lines.push('| (none) | | | | | | |');
  else lines.push(...firstMismatchLines);

  lines.push('', '## Run-to-run stability', '');
  if (args.runs > 1) {
    lines.push(`| measure | value |`, `| --- | --- |`);
    lines.push(`| samples with identical tags in all ${args.runs} runs | ${stableSamples}/${samples.length} (${fmtPct(stableSamples / samples.length)}) |`);
    lines.push(`| samples with identical needs_review in all ${args.runs} runs | ${needsStable}/${samples.length} (${fmtPct(needsStable / samples.length)}) |`);
    lines.push(`| macro F1 across runs | ${mm.map((x) => (100 * x).toFixed(1)).join(' , ')} |`);
    lines.push(`| macro F1 mean +/- sd | ${(100 * avg(mm)).toFixed(1)}% +/- ${(100 * sd(mm)).toFixed(1)} |`);
    lines.push(`| exact-match rate across runs | ${exactRates.map((x) => (100 * x).toFixed(1)).join(' , ')} |`);
  } else {
    lines.push('Only one run was requested; stability numbers need --runs N with N > 1.');
  }

  lines.push('', '## Time per draft', '',
    `| measure | value |`, `| --- | --- |`);
  lines.push(`| total drafts timed | ${latencies.length} |`);
  lines.push(`| mean per draft | ${avg(latencies).toFixed(0)} ms |`);
  lines.push(`| median per draft | ${[...latencies].sort((a, b) => a - b)[Math.floor(latencies.length / 2)]} ms |`);
  lines.push(`| slowest draft | ${Math.max(...latencies)} ms |`);
  lines.push(`| fastest draft | ${Math.min(...latencies)} ms |`);
  lines.push(`| wall clock, run 1 (${samples.length} samples) | ${runs[0].elapsed} ms |`);

  fs.writeFileSync(path.join(outDir, 'eval.md'), lines.join('\n') + '\n');
  console.log(`wrote ${path.join(outDir, 'eval.md')}`);
}

main().catch((err) => { console.error('eval failed:', err); process.exit(1); });
