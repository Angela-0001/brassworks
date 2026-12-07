// Review app frontend: list, filter, open, decide. The draft is always shown
// as a draft; decisions are recorded separately with history.

let apps = [];
let selectedId = null;
const areas = [];

const els = {
  body: document.getElementById('list-body'),
  q: document.getElementById('q'),
  status: document.getElementById('f-status'),
  review: document.getElementById('f-review'),
  area: document.getElementById('f-area'),
  channel: document.getElementById('f-channel'),
  count: document.getElementById('count'),
};

async function refreshList() {
  apps = await (await fetch('/api/applications')).json();
  const areaSet = new Set();
  apps.forEach((a) => a.requested_areas.forEach((x) => areaSet.add(x)));
  els.area.innerHTML = '<option value="all">any area</option>'
    + [...areaSet].sort().map((a) => `<option value="${a}">${a}</option>`).join('');
  renderList();
}

function matches(a) {
  const q = els.q.value.trim().toLowerCase();
  if (q && !(`${a.application_id} ${a.name} ${a.draft_summary}`.toLowerCase().includes(q))) return false;
  if (els.status.value === 'pending' && a.decision) return false;
  if (els.status.value === 'decided' && !a.decision) return false;
  if (els.review.value !== 'all' && String(a.needs_review) !== els.review.value) return false;
  if (els.area.value !== 'all' && !a.requested_areas.includes(els.area.value)) return false;
  if (els.channel.value !== 'all' && a.channel !== els.channel.value) return false;
  return true;
}

function renderList() {
  const rows = apps.filter(matches);
  els.count.textContent = `${rows.length} of ${apps.length} applications`;
  els.body.innerHTML = rows.map((a) => {
    const dec = a.decision
      ? `<span class="decision-chip dc-${a.decision}">${a.decision.replace(/_/g, ' ')}</span>`
      : '<span class="muted">-</span>';
    return `<tr class="clickable ${a.application_id === selectedId ? 'sel' : ''}" data-id="${a.application_id}">
      <td>${a.application_id}</td>
      <td>${escapeHtml(a.name || '')}</td>
      <td>${a.requested_areas.join(', ')}</td>
      <td>${a.channel}</td>
      <td>${a.needs_review ? '<span class="badge flag">review</span>' : ''}</td>
      <td>${dec}</td>
    </tr>`;
  }).join('');
  els.body.querySelectorAll('tr').forEach((tr) => {
    tr.addEventListener('click', () => openDetail(tr.dataset.id));
  });
}

async function openDetail(id) {
  selectedId = id;
  renderList();
  const data = await (await fetch(`/api/applications/${encodeURIComponent(id)}`)).json();
  const d = document.getElementById('detail');
  const app = data.application;
  const draft = data.draft;
  const dec = data.decision;
  const current = dec ? dec.history[dec.history.length - 1] : null;

  const checks = (data.rule_checks || []).map((c) =>
    `<tr><td>${c.area_id}</td><td>${c.check}</td><td><span class="badge ${c.result}">${c.result}</span></td><td>${escapeHtml(c.detail)}</td></tr>`).join('');

  d.innerHTML = `
    <h2>${app.application_id} — ${escapeHtml(app.applicant?.name || '')}</h2>
    <dl>
      <dt>Submitted</dt><dd>${escapeHtml(app.submitted_at || '')} (${app.channel})</dd>
      <dt>Contact</dt><dd>${escapeHtml(app.applicant?.email || '')} ${escapeHtml(app.applicant?.phone || '')}</dd>
      <dt>Date of birth</dt><dd>${escapeHtml(app.applicant?.date_of_birth || '?')}${app.applicant?.stated_age != null ? ` (stated age ${app.applicant.stated_age})` : ''}</dd>
      <dt>Guardian</dt><dd>${app.guardian ? escapeHtml(`${app.guardian.name} (${app.guardian.relationship || '?'})`) : 'none'}</dd>
      <dt>Requested areas</dt><dd>${app.requested_areas.join(', ')}</dd>
      <dt>Inductions</dt><dd>${(app.inductions || []).map((i) => `${i.induction} on ${i.completed_on}`).join(', ') || 'none'}</dd>
      <dt>Availability</dt><dd>${escapeHtml((app.availability?.timezone || 'no timezone') + ': ' + (app.availability?.windows || []).map((w) => `${w.day} ${w.from}-${w.to}`).join('; '))}</dd>
      <dt>Emergency contact</dt><dd>${app.emergency_contact ? escapeHtml(`${app.emergency_contact.name} (${app.emergency_contact.relationship}) ${app.emergency_contact.phone}`) : 'none'}</dd>
    </dl>
    <h3>Experience</h3><blockquote>${escapeHtml(app.experience || '(none)')}</blockquote>
    <h3>Project idea</h3><blockquote>${escapeHtml(app.project_idea || '(none)')}</blockquote>

    <div class="draft-box">
      <h3>AI draft — ${escapeHtml(draft?.drafted_by || 'none')}${draft?.model ? ` (${escapeHtml(draft.model)})` : ''}</h3>
      <p class="disclaimer">This is a draft by a model, not a decision. The decision is yours.</p>
      <p>${escapeHtml(draft?.summary || 'no draft available')}</p>
      <p>${(draft?.tags || []).map((t) => `<span class="badge draft-tag">${t}</span>`).join('')}</p>
      ${(draft?.evidence || []).map((e) => `<p class="muted">evidence (${e.field}): “${escapeHtml(e.quote)}”</p>`).join('')}
      ${(draft?.suggested_areas || []).length ? `<h4>Suggested areas</h4>${draft.suggested_areas.map((s) => `<p><strong>${s.area_id}</strong> — ${escapeHtml(s.reason)}</p>`).join('')}` : ''}
      ${(draft?.questions_for_staff || []).length ? `<h4>Questions for you</h4><ul>${draft.questions_for_staff.map((q) => `<li>${escapeHtml(q)}</li>`).join('')}</ul>` : ''}
      ${draft?.needs_review ? '<p><span class="badge flag">draft flags this as needing a person</span></p>' : ''}
      ${(draft?.review_reasons || []).length ? `<p class="muted">${draft.review_reasons.map(escapeHtml).join(' · ')}</p>` : ''}
    </div>

    <h3>Rule checks (code, not the model)</h3>
    <table><thead><tr><th>Area</th><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody>${checks}</tbody></table>

    <div class="decision-box">
      <h3>Your decision</h3>
      <div class="decision-buttons">
        <button class="primary" data-decision="book_induction">Book an induction</button>
        <button class="warn" data-decision="ask_for_information">Ask for more information</button>
        <button class="bad" data-decision="decline">Decline</button>
      </div>
      <input id="reason" type="text" placeholder="Reason (required when declining; optional otherwise)">
      <p class="muted">Current: ${current ? `${current.decision}${current.reason ? ` — ${escapeHtml(current.reason)}` : ''}` : 'no decision yet'}</p>
      ${dec ? `<ol class="history">${dec.history.map((h) => `<li>${h.decided_at}: ${h.decision ?? 'cleared'}${h.reason ? ` — ${escapeHtml(h.reason)}` : ''}</li>`).join('')}</ol>` : ''}
    </div>
  `;
  d.hidden = false;
  document.getElementById('detail-empty').hidden = true;

  d.querySelectorAll('.decision-buttons button').forEach((b) => {
    b.addEventListener('click', async () => {
      const reason = document.getElementById('reason').value;
      const decision = b.dataset.decision;
      if (decision === 'decline' && !reason.trim()) {
        alert('Declining requires a reason.');
        return;
      }
      const res = await fetch('/api/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ application_id: id, decision, reason }),
      });
      if (res.ok) { await refreshListKeepSelection(); await openDetail(id); }
      else alert((await res.json()).error);
    });
  });
}

async function refreshListKeepSelection() {
  apps = await (await fetch('/api/applications')).json();
  renderList();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

[els.q, els.status, els.review, els.area, els.channel].forEach((el) => el.addEventListener('input', renderList));
refreshList();
