let apps = [];
let selectedId = null;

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

function decisionChip(d) {
  if (!d) return '<span class="muted" style="font-size:12px">—</span>';
  return `<span class="decision-chip dc-${d}">${d.replace(/_/g,' ')}</span>`;
}

function renderList() {
  const rows = apps.filter(matches);
  els.count.textContent = `${rows.length} / ${apps.length}`;
  els.body.innerHTML = rows.map((a) => `
    <tr class="clickable ${a.application_id === selectedId ? 'sel' : ''}" data-id="${a.application_id}">
      <td>
        <div class="name-cell">${escHtml(a.name || '')}</div>
        <div class="id-cell">${a.application_id}</div>
      </td>
      <td><div class="area-tags">${a.requested_areas.map(ar => `<span class="area-tag">${ar}</span>`).join('')}</div></td>
      <td>${a.needs_review ? '<span class="badge flag">⚑ review</span>' : ''}</td>
      <td>${decisionChip(a.decision)}</td>
    </tr>`).join('');
  els.body.querySelectorAll('tr').forEach((tr) =>
    tr.addEventListener('click', () => openDetail(tr.dataset.id)));
}

async function openDetail(id) {
  selectedId = id;
  renderList();
  const data = await (await fetch(`/api/applications/${encodeURIComponent(id)}`)).json();
  const app = data.application;
  const draft = data.draft;
  const dec = data.decision;
  const current = dec?.history?.filter(h => h.decision).pop();

  const checksHtml = (data.rule_checks || []).map((c) => `
    <tr>
      <td><span class="area-tag">${c.area_id}</span></td>
      <td style="font-size:12px;color:var(--muted)">${c.check}</td>
      <td><span class="badge ${c.result}">${c.result}</span></td>
      <td style="font-size:12px">${escHtml(c.detail)}</td>
    </tr>`).join('');

  const suggestedHtml = (draft?.suggested_areas || []).map(s => `
    <div style="padding:6px 0;border-bottom:1px solid var(--line);font-size:13px">
      <span class="area-tag" style="margin-right:6px">${s.area_id}</span>${escHtml(s.reason)}
    </div>`).join('');

  document.getElementById('detail').innerHTML = `
    <div class="detail-header">
      <div>
        <h2>${escHtml(app.applicant?.name || '')}</h2>
        <div class="meta">${app.application_id} &nbsp;·&nbsp; ${app.channel} &nbsp;·&nbsp; ${app.submitted_at?.slice(0,10) || ''}</div>
      </div>
      ${app.requested_areas.map(ar => `<span class="area-tag">${ar}</span>`).join(' ')}
    </div>

    <!-- APPLICATION -->
    <div class="card">
      <div class="card-header">👤 Application</div>
      <div class="card-body">
        <dl class="info-grid">
          <dt>Contact</dt><dd>${escHtml(app.applicant?.email || '')} ${escHtml(app.applicant?.phone || '')}</dd>
          <dt>Date of birth</dt><dd>${escHtml(app.applicant?.date_of_birth || '?')}${app.applicant?.stated_age != null ? ` <span class="muted">(stated ${app.applicant.stated_age})</span>` : ''}</dd>
          <dt>Guardian</dt><dd>${app.guardian ? escHtml(`${app.guardian.name} (${app.guardian.relationship || '?'})`) : '<span class="muted">none</span>'}</dd>
          <dt>Inductions</dt><dd>${(app.inductions || []).map(i => `${i.induction} <span class="muted">${i.completed_on}</span>`).join(', ') || '<span class="muted">none</span>'}</dd>
          <dt>Availability</dt><dd style="font-size:12.5px">${escHtml((app.availability?.timezone || 'no timezone') + ': ' + (app.availability?.windows || []).map(w => `${w.day} ${w.from}–${w.to}`).join(', '))}</dd>
          <dt>Emergency</dt><dd>${app.emergency_contact ? escHtml(`${app.emergency_contact.name} · ${app.emergency_contact.phone}`) : '<span class="muted">none</span>'}</dd>
        </dl>
        <div style="margin-top:12px">
          <div class="section-title">Experience</div>
          <blockquote>${escHtml(app.experience || '(none)')}</blockquote>
          <div class="section-title" style="margin-top:10px">Project idea</div>
          <blockquote>${escHtml(app.project_idea || '(none)')}</blockquote>
        </div>
      </div>
    </div>

    <!-- DRAFT -->
    <div class="draft-card card">
      <div class="card-header">✦ AI Draft &nbsp;<span style="font-weight:400;font-size:12px">${escHtml(draft?.drafted_by || 'none')}${draft?.model ? ` · ${escHtml(draft.model)}` : ''}</span></div>
      <div class="card-body">
        <div class="draft-banner">⚠ This is a draft by a model — not a decision. The decision is yours.</div>
        <div class="draft-summary">${escHtml(draft?.summary || 'No draft available.')}</div>
        ${(draft?.tags || []).length ? `<div class="tag-row">${draft.tags.map(t => `<span class="draft-tag">${t}</span>`).join('')}</div>` : ''}
        ${(draft?.evidence || []).length ? `<div>${draft.evidence.map(e => `<div class="evidence-item">📎 <em>${e.field}</em>: "${escHtml(e.quote)}"</div>`).join('')}</div>` : ''}
        ${suggestedHtml ? `<div style="margin-top:10px"><div class="section-title">Suggested areas</div>${suggestedHtml}</div>` : ''}
        ${(draft?.questions_for_staff || []).length ? `<div style="margin-top:10px"><div class="section-title">Questions for you</div><ul class="questions-list">${draft.questions_for_staff.map(q => `<li>${escHtml(q)}</li>`).join('')}</ul></div>` : ''}
        ${draft?.needs_review ? `<div style="margin-top:10px"><span class="badge flag">⚑ draft flags this for review</span> <span class="muted" style="font-size:12px">${(draft.review_reasons || []).join(' · ')}</span></div>` : ''}
      </div>
    </div>

    <!-- RULE CHECKS -->
    <div class="card">
      <div class="card-header">✓ Rule checks <span style="font-weight:400;font-size:12px">(code, not the model)</span></div>
      <div class="card-body" style="padding:0">
        <table class="checks-table">
          <thead><tr><th>Area</th><th>Check</th><th>Result</th><th>Detail</th></tr></thead>
          <tbody>${checksHtml}</tbody>
        </table>
      </div>
    </div>

    <!-- DECISION -->
    <div class="card decision-card">
      <div class="card-header">📋 Your decision</div>
      <div class="card-body">
        <div class="decision-buttons">
          <button class="btn-book" data-decision="book_induction">✓ Book an induction</button>
          <button class="btn-ask" data-decision="ask_for_information">? Ask for more information</button>
          <button class="btn-decline" data-decision="decline">✕ Decline</button>
        </div>
        <input id="reason" type="text" placeholder="Reason (required when declining, optional otherwise)">
        <div class="current-decision">
          Current: ${current ? `<strong>${current.decision.replace(/_/g,' ')}</strong>${current.reason ? ` — ${escHtml(current.reason)}` : ''}` : '<span class="muted">no decision yet</span>'}
        </div>
        ${dec?.history?.length ? `<ul class="history">${dec.history.filter(h=>h.decision).map(h => `<li><span class="ts muted">${h.decided_at.slice(0,16).replace('T',' ')}</span> <strong>${h.decision.replace(/_/g,' ')}</strong>${h.reason ? ` — ${escHtml(h.reason)}` : ''}</li>`).join('')}</ul>` : ''}
      </div>
    </div>`;

  document.getElementById('detail').hidden = false;
  document.getElementById('detail-empty').hidden = true;

  document.querySelectorAll('.decision-buttons button').forEach((b) => {
    b.addEventListener('click', async () => {
      const reason = document.getElementById('reason').value.trim();
      const decision = b.dataset.decision;
      if (decision === 'decline' && !reason) { alert('Declining requires a reason.'); return; }
      const res = await fetch('/api/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ application_id: id, decision, reason }),
      });
      if (res.ok) { apps = await (await fetch('/api/applications')).json(); renderList(); await openDetail(id); }
      else alert((await res.json()).error);
    });
  });
}

// wrap table body in scrollable div
document.querySelector('#list-pane').insertAdjacentHTML('afterbegin', '');
const table = document.getElementById('list');
const wrapper = document.createElement('div');
wrapper.className = 'list-scroll';
table.parentNode.insertBefore(wrapper, table);
wrapper.appendChild(table);

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

[els.q, els.status, els.review, els.area, els.channel].forEach(el => el.addEventListener('input', renderList));
refreshList();
