// Review web app. One command:  node app/server.js  (or npm run app)
//   --input <data folder>   (default: data)
//   --output <output folder> (default: output)
//   --port <n>              (default: 3000)
// The model drafts; the staff member decides. Decisions live in their own
// store with a history of every change, exportable to decisions.csv.

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCsv, parseCsv } from '../src/csv.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const args = { input: 'data', output: 'output', port: 3000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') args.input = argv[++i];
    else if (a === '--output') args.output = argv[++i];
    else if (a === '--port') args.port = Number(argv[++i]) || 3000;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const inDir = path.resolve(args.input);
const outDir = path.resolve(args.output);
const storePath = path.join(__dirname, 'decisions_store.json');

// ---- load pipeline artefacts ----
function loadState() {
  const raw = fs.readFileSync(path.join(inDir, 'applications.jsonl'), 'utf8')
    .split(/\r?\n/).filter((l) => l.trim());
  const apps = [];
  for (let i = 0; i < raw.length; i++) {
    try { apps.push(JSON.parse(raw[i])); } catch { /* rejected line, not shown */ }
  }
  const superseded = new Set();
  if (fs.existsSync(path.join(outDir, 'superseded.csv'))) {
    for (const row of parseCsv(fs.readFileSync(path.join(outDir, 'superseded.csv'), 'utf8')).slice(1)) {
      if (row[0]) superseded.add(row[0]);
    }
  }
  const checks = new Map();
  if (fs.existsSync(path.join(outDir, 'rule_checks.csv'))) {
    const rows = parseCsv(fs.readFileSync(path.join(outDir, 'rule_checks.csv'), 'utf8'));
    const header = rows[0];
    for (const r of rows.slice(1)) {
      const obj = {};
      header.forEach((h, i) => { obj[h] = r[i] ?? ''; });
      (checks.get(obj.application_id) || checks.set(obj.application_id, []).get(obj.application_id))
        .push(obj);
    }
  }
  const drafts = new Map();
  if (fs.existsSync(path.join(outDir, 'drafts.jsonl'))) {
    for (const line of fs.readFileSync(path.join(outDir, 'drafts.jsonl'), 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const d = JSON.parse(line);
      drafts.set(d.application_id, d);
    }
  }
  // Only current applications (valid, not superseded) are shown: exactly the
  // set the pipeline drafted. Rejected and superseded lines are excluded,
  // and a duplicated application_id is shown once.
  const seenIds = new Set();
  const current = apps.filter((a) => a.application_id && drafts.has(a.application_id)
    && !seenIds.has(a.application_id) && seenIds.add(a.application_id));
  return { apps: current, superseded, checks, drafts };
}

function loadStore() {
  try { return JSON.parse(fs.readFileSync(storePath, 'utf8')); } catch { return {}; }
}
function saveStore(store) {
  fs.writeFileSync(storePath, JSON.stringify(store, null, 2));
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/applications', (req, res) => {
  const { apps, superseded, drafts } = loadState();
  const store = loadStore();
  const list = apps
    .filter((a) => !superseded.has(a.application_id))
    .map((a) => {
      const draft = drafts.get(a.application_id);
      const dec = store[a.application_id];
      return {
        application_id: a.application_id,
        name: a.applicant?.name,
        submitted_at: a.submitted_at,
        channel: a.channel,
        requested_areas: a.requested_areas,
        needs_review: draft?.needs_review ?? true,
        draft_summary: draft?.summary || '',
        drafted_by: draft?.drafted_by || '',
        decision: dec ? dec.history[dec.history.length - 1].decision : null,
      };
    })
    .sort((a, b) => String(a.application_id).localeCompare(String(b.application_id)));
  res.json(list);
});

app.get('/api/applications/:id', (req, res) => {
  const { apps, superseded, checks, drafts } = loadState();
  const store = loadStore();
  const id = req.params.id;
  const appObj = apps.find((a) => a.application_id === id && !superseded.has(id));
  if (!appObj) return res.status(404).json({ error: 'unknown application' });
  res.json({
    application: appObj,
    rule_checks: checks.get(id) || [],
    draft: drafts.get(id) || null,
    decision: store[id] || null,
  });
});

const DECISIONS = ['book_induction', 'ask_for_information', 'decline'];

app.post('/api/decisions', (req, res) => {
  const { application_id, decision, reason } = req.body || {};
  if (!application_id) return res.status(400).json({ error: 'application_id required' });
  if (!DECISIONS.includes(decision)) {
    return res.status(400).json({ error: `decision must be one of ${DECISIONS.join(', ')}` });
  }
  if (decision === 'decline' && !String(reason || '').trim()) {
    return res.status(400).json({ error: 'decline requires a reason' });
  }
  const store = loadStore();
  const prev = store[application_id]?.history || [];
  const entry = {
    decision,
    reason: String(reason || '').trim(),
    decided_at: new Date().toISOString(),
  };
  store[application_id] = {
    application_id,
    history: [...prev, entry],
  };
  saveStore(store);
  res.json(store[application_id]);
});

app.delete('/api/decisions/:id', (req, res) => {
  const store = loadStore();
  const prev = store[req.params.id]?.history || [];
  store[req.params.id] = {
    application_id: req.params.id,
    history: [...prev, { decision: null, reason: '', decided_at: new Date().toISOString() }],
  };
  saveStore(store);
  res.json(store[req.params.id]);
});

app.get('/decisions.csv', (req, res) => {
  const store = loadStore();
  const rows = [];
  for (const entry of Object.values(store)) {
    for (const h of entry.history) {
      if (h.decision) rows.push({
        application_id: entry.application_id,
        decision: h.decision,
        reason: h.reason,
        decided_at: h.decided_at,
      });
    }
  }
  const csv = toCsv(rows, ['application_id', 'decision', 'reason', 'decided_at']);
  fs.writeFileSync(path.join(outDir, 'decisions.csv'), csv);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="decisions.csv"');
  res.send(csv);
});

app.listen(args.port, () => {
  console.log(`Brasswork review app: http://localhost:${args.port}`);
  console.log(`reading applications from ${inDir}, pipeline output from ${outDir}`);
});
