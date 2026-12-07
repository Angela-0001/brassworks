let apps = [];
let selectedId = null;

const els = {
  body: document.getElementById('list-body'),
  q: document.getElementById('q'),
  status: document.getElementById('f-status'),
  review: document.getElementById('f-review'),
  area: document.getElementById('f-area'),
  channel: document.getElementById('f-channel'),
  count: document.getElementById('hdr-count'),
};

async function refreshList() {
  apps = await (await fetch('/api/applications')).json();
  const areaSet = new Set();
  apps.forEach(a => a.requested_areas.forEach(x => areaSet.add(x)));
  els.area.innerHTML = '<option value="all">any area</option>'
    + [...areaSet].sort().map(a => `<option value="${a}">${a}</option>`).join('');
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

function decChip(d) {
  if (!d) return '<span style="color:#ccc">—</span>';
  const map = { book_induction: 'chip-ok', ask_for_information: 'chip-warn', decline: 'chip-bad' };
  return `<span class="chip ${map[d]||''}">${d.replace(/_/g,' ')}</span>`;
}

function renderList() {
  const rows = apps.filter(matches);
  els.count.textContent = `${rows.length} / ${apps.length}`;
  els.body.innerHTML = rows.map(a => `
    <tr class="${a.application_id === selectedId ? 'sel' : ''}" data-id="${a.application_id}">
      <td class="td-name">
        <div class="name">${esc(a.name||'')}</div>
        <div class="id">${a.application_id}</div>
      </td>
      <td>${a.requested_areas.map(ar=>`<span class="chip chip-area">${ar}</span>`).join('')}</td>
      <td style="font-size:12px;color:#666;max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc((a.draft_summary||'').slice(0,80))}</td>
      <td>${a.needs_review ? '<span class="chip chip-flag">⚑ review</span>' : ''}</td>
      <td>${decChip(a.decision)}</td>
    </tr>`).join('');
  els.body.querySelectorAll('tr').forEach(tr =>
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

  const checksHtml = (data.rule_checks||[]).map(c=>`
    <tr>
      <td><span class="chip chip-area">${c.area_id}</span></td>
      <td style="color:#888;font-size:12px">${c.check}</td>
      <td><span class="badge ${c.result}">${c.result}</span></td>
      <td style="font-size:12.5px">${esc(c.detail)}</td>
    </tr>`).join('');

  const suggestedHtml = (draft?.suggested_areas||[]).map(s=>
    `<div style="padding:5px 0;border-bottom:1px solid #f0f0f0;font-size:13px">
      <span class="chip chip-area">${s.area_id}</span> ${esc(s.reason)}
    </div>`).join('');

  document.getElementById('detail').innerHTML = `
    <div class="detail-name">${esc(app.applicant?.name||'')}</div>
    <div class="detail-meta">${app.application_id} · ${app.channel} · ${(app.submitted_at||'').slice(0,10)}</div>

    <div class="card">
      <div class="card-hdr">👤 Application</div>
      <div class="card-body">
        <dl class="grid">
          <dt>Contact</dt><dd>${esc(app.applicant?.email||'')} ${esc(app.applicant?.phone||'')}</dd>
          <dt>Date of birth</dt><dd>${esc(app.applicant?.date_of_birth||'?')}${app.applicant?.stated_age!=null?` <span style="color:#999">(stated ${app.applicant.stated_age})</span>`:''}</dd>
          <dt>Guardian</dt><dd>${app.guardian?esc(`${app.guardian.name} (${app.guardian.relationship||'?'})`):'<span style="color:#ccc">none</span>'}</dd>
          <dt>Inductions</dt><dd>${(app.inductions||[]).map(i=>`${i.induction} <span style="color:#999">${i.completed_on}</span>`).join(', ')||'<span style="color:#ccc">none</span>'}</dd>
          <dt>Availability</dt><dd style="font-size:12.5px">${esc((app.availability?.timezone||'no timezone')+': '+(app.availability?.windows||[]).map(w=>`${w.day} ${w.from}–${w.to}`).join(', '))}</dd>
        </dl>
        <div style="margin-top:12px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#999;margin-bottom:4px">Experience</div>
        <bq>${esc(app.experience||'(none)')}</bq>
        <div style="margin-top:10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#999;margin-bottom:4px">Project idea</div>
        <bq>${esc(app.project_idea||'(none)')}</bq>
      </div>
    </div>

    <div class="card draft-card">
      <div class="card-hdr">✦ AI Draft <span class="sub">${esc(draft?.drafted_by||'none')}${draft?.model?' · '+esc(draft.model):''}</span></div>
      <div class="card-body">
        <div class="draft-warning">⚠ This is a model draft — not a decision. The decision is yours.</div>
        <div class="draft-summary">${esc(draft?.summary||'No draft available.')}</div>
        ${(draft?.tags||[]).length?`<div class="tag-row">${draft.tags.map(t=>`<span class="draft-tag">${t}</span>`).join('')}</div>`:''}
        ${(draft?.evidence||[]).length?draft.evidence.map(e=>`<div class="evidence">📎 <em>${e.field}</em>: "${esc(e.quote)}"</div>`).join(''):''}
        ${suggestedHtml?`<div style="margin-top:10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#999;margin-bottom:4px">Suggested areas</div>${suggestedHtml}`:''}
        ${(draft?.questions_for_staff||[]).length?`<div style="margin-top:10px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#999;margin-bottom:4px">Questions for you</div><ul class="qs">${draft.questions_for_staff.map(q=>`<li>${esc(q)}</li>`).join('')}</ul>`:''}
        ${draft?.needs_review?`<div style="margin-top:8px"><span class="chip chip-flag">⚑ flagged for review</span> <span style="color:#888;font-size:12px">${(draft.review_reasons||[]).join(' · ')}</span></div>`:''}
      </div>
    </div>

    <div class="card">
      <div class="card-hdr">✓ Rule checks <span class="sub">code, not the model</span></div>
      <div style="padding:0">
        <table class="checks">
          <thead><tr><th>Area</th><th>Check</th><th>Result</th><th>Detail</th></tr></thead>
          <tbody>${checksHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="card dec-card">
      <div class="card-hdr">📋 Your decision</div>
      <div class="card-body">
        <div class="dec-btns">
          <button class="btn-book" data-decision="book_induction">✓ Book induction</button>
          <button class="btn-ask" data-decision="ask_for_information">? Ask for info</button>
          <button class="btn-decline" data-decision="decline">✕ Decline</button>
        </div>
        <input id="reason" type="text" placeholder="Reason (required when declining)">
        <div class="cur-dec">Current: ${current?`<strong>${current.decision.replace(/_/g,' ')}</strong>${current.reason?' — '+esc(current.reason):''}` : '<span style="color:#aaa">no decision yet</span>'}</div>
        ${dec?.history?.filter(h=>h.decision).length?`<ul class="hist">${dec.history.filter(h=>h.decision).map(h=>`<li><span style="flex-shrink:0">${h.decided_at.slice(0,16).replace('T',' ')}</span><strong>${h.decision.replace(/_/g,' ')}</strong>${h.reason?' — '+esc(h.reason):''}</li>`).join('')}</ul>`:''}
      </div>
    </div>`;

  document.getElementById('detail').style.display = 'block';
  document.getElementById('right-empty').style.display = 'none';

  document.querySelectorAll('.dec-btns button').forEach(b => {
    b.addEventListener('click', async () => {
      const reason = document.getElementById('reason').value.trim();
      const decision = b.dataset.decision;
      if (decision === 'decline' && !reason) { alert('Declining requires a reason.'); return; }
      const res = await fetch('/api/decisions', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({application_id: id, decision, reason}),
      });
      if (res.ok) { apps = await (await fetch('/api/applications')).json(); renderList(); await openDetail(id); }
      else alert((await res.json()).error);
    });
  });
}

// Drag to resize
const divider = document.getElementById('divider');
const left = document.getElementById('left');
let dragging = false, startX = 0, startW = 0;
divider.addEventListener('mousedown', e => {
  dragging = true; startX = e.clientX; startW = left.offsetWidth;
  divider.classList.add('dragging');
  document.body.style.userSelect = 'none';
  document.body.style.cursor = 'col-resize';
});
document.addEventListener('mousemove', e => {
  if (!dragging) return;
  const w = Math.max(220, Math.min(600, startW + e.clientX - startX));
  left.style.width = w + 'px';
});
document.addEventListener('mouseup', () => {
  dragging = false;
  divider.classList.remove('dragging');
  document.body.style.userSelect = '';
  document.body.style.cursor = '';
});

function esc(s) {
  return String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

[els.q, els.status, els.review, els.area, els.channel].forEach(el => el.addEventListener('input', renderList));
refreshList();
