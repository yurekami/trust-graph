import { api, toast } from '../api.js';

const API_BASE = '/api';

// ---------------------------------------------------------------------------
// Researcher-specific API helpers (inline, not modifying api.js)
// ---------------------------------------------------------------------------

async function apiGet(path, params) {
  const url = new URL(API_BASE + path, location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => { if (v != null) url.searchParams.set(k, String(v)); });
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function apiPost(path, data) {
  const res = await fetch(API_BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function apiPut(path, data) {
  const res = await fetch(API_BASE + path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

const researcherApi = {
  list: () => apiGet('/researchers'),
  get: (id) => apiGet(`/researchers/${id}`),
  create: (data) => apiPost('/researchers', data),
  updateExpertise: (id, domain) => apiPut(`/researchers/${id}/expertise`, domain),
  recordReading: (id, entityId) => apiPost(`/researchers/${id}/reading/${entityId}`),
  getRecommendations: (id) => apiGet(`/researchers/${id}/recommendations`),
  getDigest: (id) => apiGet(`/researchers/${id}/digest`),
  findExperts: (id, keywords) => apiGet(`/researchers/${id}/find-experts`, { keywords }),
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function confidenceColor(score) {
  if (score >= 0.75) return '#22c55e';
  if (score >= 0.5) return '#f59e0b';
  return '#ef4444';
}

function renderExpertisePills(expertise) {
  if (!expertise || expertise.length === 0) return '<span class="tag">No expertise set</span>';
  return expertise.map(d => `
    <span class="tag" title="Confidence: ${(d.confidence * 100).toFixed(0)}%"
          style="border-left: 4px solid ${confidenceColor(d.confidence)}; padding-left: 6px;">
      ${escHtml(d.name)}
      <span style="font-size:0.75em; color:#888;">${(d.confidence * 100).toFixed(0)}%</span>
    </span>
  `).join('');
}

function renderRecommendationCards(recs, serendipityIds) {
  if (!recs || recs.length === 0) return '<p class="loading-placeholder">No recommendations found.</p>';
  return recs.map(r => {
    const isSerendipity = serendipityIds && serendipityIds.has(r.entity_id);
    const scoreColor = confidenceColor(r.relevance_score);
    return `
      <article class="entity-card" style="${isSerendipity ? 'border-left: 4px solid #a855f7;' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${escHtml(r.entity_id)}</strong>
          ${isSerendipity ? '<span class="tag" style="background:#a855f7;color:#fff;font-size:0.75em;">Serendipity</span>' : ''}
        </div>
        <div style="margin: 4px 0;">
          <div style="background:#e5e7eb; border-radius:4px; height:6px; overflow:hidden;">
            <div style="width:${(r.relevance_score * 100).toFixed(0)}%; height:100%; background:${scoreColor};"></div>
          </div>
          <span style="font-size:0.8em; color:#6b7280;">Relevance: ${(r.relevance_score * 100).toFixed(0)}%</span>
        </div>
        <p style="font-size:0.85em; color:#374151; margin:4px 0 0;">${escHtml(r.reason)}</p>
      </article>
    `;
  }).join('');
}

// ---------------------------------------------------------------------------
// Expertise domain builder
// ---------------------------------------------------------------------------

let _domainCount = 0;

function addDomainRow(container) {
  _domainCount++;
  const idx = _domainCount;
  const row = document.createElement('div');
  row.className = 'domain-row';
  row.dataset.idx = String(idx);
  row.style.cssText = 'display:grid; grid-template-columns:1fr 2fr 130px auto; gap:8px; align-items:center; margin-bottom:8px;';
  row.innerHTML = `
    <input type="text" placeholder="Domain name" name="domain_name_${idx}" />
    <input type="text" placeholder="Keywords (comma-separated)" name="domain_keywords_${idx}" />
    <label style="display:flex; align-items:center; gap:4px; font-size:0.85em;">
      <input type="range" name="domain_confidence_${idx}" min="0" max="1" step="0.05" value="0.5"
             style="width:64px;" />
      <span class="conf-label">50%</span>
    </label>
    <button type="button" class="secondary remove-domain-btn" style="padding:4px 8px;">✕</button>
  `;
  row.querySelector(`[name="domain_confidence_${idx}"]`).addEventListener('input', function () {
    row.querySelector('.conf-label').textContent = (this.value * 100).toFixed(0) + '%';
  });
  row.querySelector('.remove-domain-btn').addEventListener('click', () => row.remove());
  container.appendChild(row);
}

function collectDomains(form) {
  return Array.from(form.querySelectorAll('.domain-row')).map(row => {
    const idx = row.dataset.idx;
    return {
      name: (form.querySelector(`[name="domain_name_${idx}"]`)?.value ?? '').trim(),
      keywords: (form.querySelector(`[name="domain_keywords_${idx}"]`)?.value ?? '')
        .split(',').map(k => k.trim()).filter(Boolean),
      confidence: parseFloat(form.querySelector(`[name="domain_confidence_${idx}"]`)?.value ?? '0.5'),
    };
  }).filter(d => d.name);
}

// ---------------------------------------------------------------------------
// Detail panel
// ---------------------------------------------------------------------------

async function showDetail(researcher, detailPanel) {
  detailPanel.style.display = 'block';
  detailPanel.innerHTML = `
    <div style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; padding:1.5rem;">
      <h2 style="margin-top:0;">${escHtml(researcher.name)}</h2>
      ${researcher.affiliation ? `<p style="color:#6b7280; margin-top:-0.5rem;">${escHtml(researcher.affiliation)}</p>` : ''}

      <section style="margin-bottom:1rem;">
        <h3 style="font-size:1em; color:#374151;">Expertise Domains</h3>
        <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
          ${renderExpertisePills(researcher.expertise)}
        </div>
        ${researcher.expertise.map(d => `
          <div style="margin-top:4px;">
            <small><strong>${escHtml(d.name)}</strong>: ${d.keywords.map(escHtml).join(', ') || 'no keywords'}</small>
            <div style="background:#e5e7eb; border-radius:4px; height:4px; margin-top:2px; overflow:hidden;">
              <div style="width:${(d.confidence * 100).toFixed(0)}%; height:100%; background:${confidenceColor(d.confidence)};"></div>
            </div>
          </div>
        `).join('')}
      </section>

      <section style="margin-bottom:1rem;">
        <h3 style="font-size:1em; color:#374151;">Interests</h3>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${researcher.interests.length
            ? researcher.interests.map(i => `<span class="tag">${escHtml(i)}</span>`).join('')
            : '<span style="color:#6b7280; font-size:0.85em;">None set</span>'}
        </div>
      </section>

      <section style="margin-bottom:1rem;">
        <h3 style="font-size:1em; color:#374151;">Reading History (${researcher.reading_history.length})</h3>
        ${researcher.reading_history.length
          ? `<ul style="font-size:0.85em; max-height:100px; overflow-y:auto; padding-left:1.2em; margin:0;">
              ${researcher.reading_history.map(id => `<li><code>${escHtml(id)}</code></li>`).join('')}
            </ul>`
          : '<span style="color:#6b7280; font-size:0.85em;">No history yet.</span>'}
      </section>

      <section style="margin-bottom:1rem;">
        <h3 style="font-size:1em; color:#374151;">Recommendations</h3>
        <button id="get-recs-btn">Get Recommendations</button>
        <div id="recs-panel" style="margin-top:8px;"></div>
      </section>

      <section>
        <h3 style="font-size:1em; color:#374151;">Daily Digest</h3>
        <button id="get-digest-btn">Get Daily Digest</button>
        <div id="digest-panel" style="margin-top:8px;"></div>
      </section>
    </div>
  `;

  detailPanel.querySelector('#get-recs-btn').addEventListener('click', async () => {
    const panel = document.getElementById('recs-panel');
    panel.innerHTML = '<p class="loading-placeholder">Loading...</p>';
    try {
      const recs = await researcherApi.getRecommendations(researcher.id);
      panel.innerHTML = renderRecommendationCards(recs, null);
    } catch (err) {
      panel.innerHTML = '';
      toast(`Recommendations failed: ${err.message}`, 'error');
    }
  });

  detailPanel.querySelector('#get-digest-btn').addEventListener('click', async () => {
    const panel = document.getElementById('digest-panel');
    panel.innerHTML = '<p class="loading-placeholder">Loading...</p>';
    try {
      const recs = await researcherApi.getDigest(researcher.id);
      const serendipityIds = new Set(
        recs.filter(r => r.reason && r.reason.startsWith('Serendipity')).map(r => r.entity_id)
      );
      panel.innerHTML = renderRecommendationCards(recs, serendipityIds);
    } catch (err) {
      panel.innerHTML = '';
      toast(`Digest failed: ${err.message}`, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// Researcher list
// ---------------------------------------------------------------------------

async function loadResearchers(listEl, detailPanel) {
  listEl.innerHTML = '<p class="loading-placeholder">Loading researchers...</p>';
  try {
    const researchers = await researcherApi.list();
    if (researchers.length === 0) {
      listEl.innerHTML = '<p class="loading-placeholder">No researchers yet. Create one below.</p>';
      return;
    }
    listEl.innerHTML = researchers.map(r => `
      <article class="entity-card researcher-card" data-id="${escHtml(r.id)}"
               style="cursor:pointer; transition: box-shadow 0.15s;">
        <h3 style="margin:0 0 4px;">${escHtml(r.name)}</h3>
        ${r.affiliation ? `<p style="color:#6b7280; font-size:0.85em; margin:0 0 6px;">${escHtml(r.affiliation)}</p>` : ''}
        <div style="display:flex; flex-wrap:wrap; gap:4px;">
          ${renderExpertisePills(r.expertise)}
        </div>
        ${r.interests.length
          ? `<p style="font-size:0.8em; color:#374151; margin:4px 0 0;">
               Interests: ${r.interests.map(escHtml).join(', ')}
             </p>`
          : ''}
      </article>
    `).join('');

    listEl.querySelectorAll('.researcher-card').forEach(card => {
      card.addEventListener('click', async () => {
        listEl.querySelectorAll('.researcher-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        const r = researchers.find(x => x.id === card.dataset.id);
        if (r) await showDetail(r, detailPanel);
      });
    });
  } catch (err) {
    listEl.innerHTML = '<p class="loading-placeholder">Failed to load researchers.</p>';
    toast(`Load error: ${err.message}`, 'warning');
  }
}

// ---------------------------------------------------------------------------
// Main render
// ---------------------------------------------------------------------------

export async function render(container) {
  _domainCount = 0;

  container.innerHTML = `
    <div class="page-header">
      <h1>Researcher Profiles</h1>
    </div>

    <div style="display:grid; grid-template-columns:1fr 1fr; gap:2rem; align-items:start;">

      <!-- Left: list + create + find experts -->
      <div>
        <section style="margin-bottom:1.5rem;">
          <h2>All Researchers</h2>
          <div id="researchers-list" class="search-results"></div>
        </section>

        <section style="margin-bottom:1.5rem;">
          <h2>Create Researcher</h2>
          <form id="create-researcher-form" class="form-grid">
            <label>Name
              <input type="text" name="name" required placeholder="Full name" />
            </label>
            <label>Affiliation
              <input type="text" name="affiliation" placeholder="Institution / organization" />
            </label>
            <label>Interests
              <input type="text" name="interests" placeholder="Comma-separated interests" />
            </label>
            <div>
              <p style="font-weight:600; margin:0 0 6px;">Expertise Domains</p>
              <div id="domains-container"></div>
              <button type="button" id="add-domain-btn" class="secondary" style="margin-top:4px; font-size:0.85em;">
                + Add Domain
              </button>
            </div>
            <div class="dialog-actions" style="margin-top:8px;">
              <button type="submit">Create Researcher</button>
            </div>
          </form>
        </section>

        <section>
          <h2>Find Experts</h2>
          <div style="display:flex; gap:8px; margin-bottom:8px;">
            <input type="text" id="expert-keywords" placeholder="Keywords (comma-separated)" style="flex:1;" />
            <button id="find-experts-btn">Find</button>
          </div>
          <div id="experts-results"></div>
        </section>
      </div>

      <!-- Right: detail panel -->
      <div id="researcher-detail" style="display:none; position:sticky; top:1rem;">
        <p class="loading-placeholder">Select a researcher to view details.</p>
      </div>

    </div>
  `;

  const listEl = document.getElementById('researchers-list');
  const detailPanel = document.getElementById('researcher-detail');
  const domainsContainer = document.getElementById('domains-container');

  document.getElementById('add-domain-btn').addEventListener('click', () => {
    addDomainRow(domainsContainer);
  });

  document.getElementById('create-researcher-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      name: (fd.get('name') ?? '').trim(),
      affiliation: (fd.get('affiliation') ?? '').trim() || null,
      interests: (fd.get('interests') ?? '').split(',').map(s => s.trim()).filter(Boolean),
      expertise: collectDomains(e.target),
    };
    try {
      await researcherApi.create(data);
      toast('Researcher created', 'success');
      e.target.reset();
      domainsContainer.innerHTML = '';
      _domainCount = 0;
      await loadResearchers(listEl, detailPanel);
    } catch (err) {
      toast(`Create failed: ${err.message}`, 'error');
    }
  });

  document.getElementById('find-experts-btn').addEventListener('click', async () => {
    const keywords = document.getElementById('expert-keywords').value.trim();
    if (!keywords) { toast('Enter keywords to search', 'warning'); return; }
    const resultsEl = document.getElementById('experts-results');
    resultsEl.innerHTML = '<p class="loading-placeholder">Searching...</p>';
    try {
      const researchers = await researcherApi.list();
      if (researchers.length === 0) {
        resultsEl.innerHTML = '<p class="loading-placeholder">No researchers exist yet.</p>';
        return;
      }
      // Use first researcher as the requester (find-experts is symmetric)
      const results = await researcherApi.findExperts(researchers[0].id, keywords);
      if (results.length === 0) {
        resultsEl.innerHTML = '<p class="loading-placeholder">No matching experts found.</p>';
        return;
      }
      resultsEl.innerHTML = results.map(r => `
        <article class="entity-card">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${escHtml(r.researcher.name)}</strong>
            <span class="tag">${(r.overlap_score * 100).toFixed(0)}% overlap</span>
          </div>
          ${r.researcher.affiliation
            ? `<small style="color:#6b7280;">${escHtml(r.researcher.affiliation)}</small>`
            : ''}
          <div style="background:#e5e7eb; border-radius:4px; height:6px; margin-top:6px; overflow:hidden;">
            <div style="width:${(r.overlap_score * 100).toFixed(0)}%; height:100%; background:#3b82f6;"></div>
          </div>
        </article>
      `).join('');
    } catch (err) {
      resultsEl.innerHTML = '';
      toast(`Search failed: ${err.message}`, 'error');
    }
  });

  await loadResearchers(listEl, detailPanel);
}
