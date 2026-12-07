#!/usr/bin/env node
// Brasswork pipeline:  <this> --input <data folder> --output <output folder> [--offline]
// Reads applications, validates, dedupes, checks rules, drafts notes.
import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { toCsv } from './csv.js';
import { validateLine, applicantKey } from './validate.js';
import { checkApplication } from './rules.js';
import { draftOffline } from './draft/offline.js';
import { createLlmDrafter } from './draft/llm.js';

function parseArgs(argv) {
  const args = { input: null, output: null, offline: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') args.input = argv[++i];
    else if (a === '--output') args.output = argv[++i];
    else if (a === '--offline') args.offline = true;
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function readJsonl(file) {
  const raw = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '');
  return raw.map((line, i) => ({ line: i + 1, raw: line }));
}

function submittedTs(app) {
  const t = Date.parse(app?.submitted_at || '');
  return Number.isNaN(t) ? -Infinity : t;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.input || !args.output) {
    console.log('Usage: node src/pipeline.js --input <data folder> --output <output folder> [--offline]');
    process.exitCode = args.help ? 0 : 1;
    return;
  }
  const inDir = path.resolve(args.input);
  const outDir = path.resolve(args.output);
  fs.mkdirSync(outDir, { recursive: true });

  const areasDoc = JSON.parse(fs.readFileSync(path.join(inDir, 'areas.json'), 'utf8'));

  // ---- read and validate ----
  const lines = readJsonl(path.join(inDir, 'applications.jsonl'));
  const rejected = [];
  const valid = [];
  const seenIds = new Set();
  for (const { line, raw } of lines) {
    let obj;
    try { obj = JSON.parse(raw); } catch { rejected.push({ line_number: line, application_id: '', reason: 'not valid JSON' }); continue; }
    const res = validateLine(obj, line, seenIds);
    if (res.ok) { seenIds.add(obj.application_id); valid.push({ obj, line }); }
    else rejected.push({ line_number: line, application_id: res.id, reason: res.reason });
  }
  console.log(`validated: ${valid.length} usable, ${rejected.length} rejected`);

  // ---- dedupe: latest submission wins per person ----
  const byPerson = new Map();
  for (const { obj, line } of valid) {
    const key = applicantKey(obj);
    if (!byPerson.has(key)) byPerson.set(key, []);
    byPerson.get(key).push({ obj, line });
  }
  const current = [];
  const superseded = [];
  for (const subs of byPerson.values()) {
    subs.sort((a, b) => (submittedTs(a.obj) - submittedTs(b.obj)) || (a.line - b.line));
    const latest = subs[subs.length - 1];
    current.push(latest.obj);
    for (const s of subs.slice(0, -1)) {
      superseded.push({ application_id: s.obj.application_id, replaced_by: latest.obj.application_id });
    }
  }
  current.sort((a, b) => String(a.application_id).localeCompare(String(b.application_id)));
  console.log(`current: ${current.length}, superseded: ${superseded.length}`);

  // ---- rule checks (pure code) ----
  const allChecks = [];
  const checksByApp = new Map();
  for (const app of current) {
    const rows = checkApplication(app, areasDoc);
    allChecks.push(...rows);
    checksByApp.set(app.application_id, rows);
  }

  // ---- drafting ----
  let drafter;
  const { LLM_BASE_URL, LLM_MODEL, LLM_API_KEY } = process.env;
  if (args.offline) {
    drafter = null;
    console.log('drafting: offline (no network calls will be made)');
  } else if (LLM_BASE_URL && LLM_MODEL && LLM_API_KEY) {
    drafter = createLlmDrafter({ baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY });
    console.log(`drafting: model ${LLM_MODEL} via ${LLM_BASE_URL}`);
  } else {
    drafter = null;
    console.log('drafting: LLM_BASE_URL/LLM_MODEL/LLM_API_KEY not all set - using offline drafts (use --offline to make this explicit)');
  }

  const drafts = [];
  const t0 = Date.now();
  // No throttle for local endpoints; throttle only for remote APIs.
  const isLocal = (process.env.LLM_BASE_URL || '').includes('localhost');
  const MIN_INTERVAL_MS = isLocal ? 0 : 500;
  let lastCall = 0;
  const CONCURRENCY = isLocal ? 4 : 1;
  let idx = 0;
  async function worker() {
    while (idx < current.length) {
      const app = current[idx++];
      const checks = checksByApp.get(app.application_id);
      const wait = MIN_INTERVAL_MS - (Date.now() - lastCall);
      if (drafter && wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastCall = Date.now();
      let draft;
      if (drafter) draft = await drafter.draft(app, checks);
      else draft = draftOffline(app, checks);
      drafts.push(draft);
      if (drafts.length % 20 === 0) {
        const llm = drafts.filter((d) => d.drafted_by === 'llm').length;
        process.stdout.write(`  ${drafts.length}/${current.length} drafted (${llm} by model)...\n`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, current.length) }, worker));
  drafts.sort((a, b) => String(a.application_id).localeCompare(String(b.application_id)));
  const llmCount = drafts.filter((d) => d.drafted_by === 'llm').length;
  console.log(`drafted ${drafts.length} notes in ${((Date.now() - t0) / 1000).toFixed(1)}s (${llmCount} by model, ${drafts.length - llmCount} offline)`);

  // ---- write outputs ----
  fs.writeFileSync(path.join(outDir, 'rejected.csv'),
    toCsv(rejected, ['line_number', 'application_id', 'reason']));
  fs.writeFileSync(path.join(outDir, 'superseded.csv'),
    toCsv(superseded, ['application_id', 'replaced_by']));
  fs.writeFileSync(path.join(outDir, 'rule_checks.csv'),
    toCsv(allChecks, ['application_id', 'area_id', 'check', 'result', 'detail']));
  fs.writeFileSync(path.join(outDir, 'drafts.jsonl'),
    drafts.map((d) => JSON.stringify(d)).join('\n') + '\n');
  console.log(`wrote rejected.csv, superseded.csv, rule_checks.csv, drafts.jsonl to ${outDir}`);
}

main().catch((err) => { console.error('pipeline failed:', err); process.exit(1); });
