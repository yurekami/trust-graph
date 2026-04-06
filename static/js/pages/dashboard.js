import { api, toast } from '../api.js';

export async function render(container) {
  container.innerHTML = `
    <div class="page-header">
      <h1>Dashboard</h1>
      <button class="secondary outline" id="refresh-btn">Refresh</button>
    </div>

    <!-- Stats cards -->
    <div class="dashboard-grid" style="margin-bottom:2rem;">
      <div class="stat-card">
        <div class="stat-value" id="stat-entities">—</div>
        <div class="stat-label">Entities</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" id="stat-claims">—</div>
        <div class="stat-label">Total Claims</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" id="stat-verified">—</div>
        <div class="stat-label">Verified Claims</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" id="stat-stream">—</div>
        <div class="stat-label">Stream Clients</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;margin-bottom:2rem;" class="recent-grid">
      <!-- Recent entities -->
      <article>
        <header><strong>Recent Entities</strong></header>
        <div id="recent-entities"><p class="loading-placeholder">Loading...</p></div>
      </article>

      <!-- Recent claims -->
      <article>
        <header><strong>Recent Claims</strong></header>
        <div id="recent-claims"><p class="loading-placeholder">Loading...</p></div>
      </article>
    </div>

    <!-- System status -->
    <article style="margin-bottom:2rem;">
      <header><strong>System Status</strong></header>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:1rem;margin-bottom:1.5rem;" id="system-status">
        <div class="stat-card">
          <div style="font-size:0.75rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:0.4rem;">Lean 4</div>
          <div id="lean-status" style="font-weight:600;">Checking...</div>
        </div>
        <div class="stat-card">
          <div style="font-size:0.75rem;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:0.4rem;">API Version</div>
          <div id="api-version" style="font-weight:600;">Checking...</div>
        </div>
      </div>
      <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
        <a href="#entities" role="button" class="secondary outline" style="font-size:0.875rem;">New Entity</a>
        <a href="#blueprints" role="button" class="secondary outline" style="font-size:0.875rem;">Submit Blueprint</a>
        <a href="#search" role="button" class="secondary outline" style="font-size:0.875rem;">Run Search</a>
      </div>
    </article>

    <!-- Welcome (shown when empty) -->
    <div id="welcome-msg" style="display:none;">
      <article style="text-align:center;padding:3rem 2rem;background:var(--color-surface-2);border:1px dashed var(--color-border);border-radius:var(--radius-lg);">
        <h2 style="margin-bottom:0.75rem;font-size:1.2rem;">Welcome to the Scientific Trust Graph</h2>
        <p style="color:var(--color-text-muted);max-width:500px;margin:0 auto 1.5rem;">
          Start by creating entities and claims, or submit a blueprint for formalization.
        </p>
        <div style="display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap;">
          <a href="#entities" role="button" style="font-size:0.875rem;">Create Entity</a>
          <a href="#blueprints" role="button" class="secondary" style="font-size:0.875rem;">Submit Blueprint</a>
        </div>
      </article>
    </div>
  `;

  container.querySelector('#refresh-btn').addEventListener('click', () => loadAll(container));
  await loadAll(container);
}

async function loadAll(container) {
  await Promise.all([
    loadStats(container),
    loadRecentEntities(container),
    loadRecentClaims(container),
    loadSystemStatus(container),
  ]);
}

async function loadStats(container) {
  const [entitiesRes, claimsRes, verifiedRes, streamRes] = await Promise.allSettled([
    api.listEntities({ limit: 100 }),
    api.listClaims({ limit: 100 }),
    api.listClaims({ limit: 100, status: 'verified' }),
    api.streamStatus(),
  ]);

  if (entitiesRes.status === 'fulfilled') {
    const v = entitiesRes.value;
    container.querySelector('#stat-entities').textContent =
      v?.total ?? (Array.isArray(v) ? v.length : (v?.items?.length ?? '—'));
  }

  if (claimsRes.status === 'fulfilled') {
    const v = claimsRes.value;
    container.querySelector('#stat-claims').textContent =
      v?.total ?? (Array.isArray(v) ? v.length : (v?.items?.length ?? '—'));
  }

  if (verifiedRes.status === 'fulfilled') {
    const v = verifiedRes.value;
    container.querySelector('#stat-verified').textContent =
      v?.total ?? (Array.isArray(v) ? v.length : (v?.items?.length ?? '—'));
  }

  if (streamRes.status === 'fulfilled') {
    const v = streamRes.value;
    container.querySelector('#stat-stream').textContent =
      v?.connected_clients ?? v?.clients ?? v?.count ?? '—';
  }
}

async function loadRecentEntities(container) {
  const el = container.querySelector('#recent-entities');
  try {
    const data  = await api.listEntities({ limit: 5 });
    const items = Array.isArray(data) ? data : (data.items ?? data.entities ?? []);
    if (items.length === 0) {
      el.innerHTML = '<p style="color:var(--color-text-muted);font-size:0.875rem;">No entities yet.</p>';
      maybeShowWelcome(container);
      return;
    }
    el.innerHTML = items.map(e => `
      <div style="padding:0.6rem 0;border-bottom:1px solid var(--color-border);display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-weight:500;font-size:0.875rem;">${escHtml(e.name ?? e.id)}</div>
          <div style="font-size:0.775rem;color:var(--color-text-muted);">${escHtml(e.entity_type ?? e.type ?? '')}</div>
        </div>
        ${e.trust_score != null
          ? `<span class="trust-score" data-level="${trustLevel(e.trust_score)}">${(e.trust_score * 100).toFixed(0)}%</span>`
          : ''}
      </div>
    `).join('');
  } catch (err) {
    el.innerHTML = `<p style="color:var(--color-text-muted);font-size:0.875rem;">Could not load entities.</p>`;
    toast(`Entities load error: ${err.message}`, 'warning');
  }
}

async function loadRecentClaims(container) {
  const el = container.querySelector('#recent-claims');
  try {
    const data  = await api.listClaims({ limit: 5 });
    const items = Array.isArray(data) ? data : (data.items ?? data.claims ?? []);
    if (items.length === 0) {
      el.innerHTML = '<p style="color:var(--color-text-muted);font-size:0.875rem;">No claims yet.</p>';
      return;
    }
    el.innerHTML = items.map(c => `
      <div style="padding:0.6rem 0;border-bottom:1px solid var(--color-border);display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:500;font-size:0.875rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(c.statement ?? c.title ?? c.id)}</div>
          <div style="font-size:0.775rem;color:var(--color-text-muted);">${escHtml(c.claim_type ?? c.type ?? '')}</div>
        </div>
        <span class="status-badge ${escHtml(c.status ?? 'proposed')}" style="flex-shrink:0;">${escHtml(c.status ?? 'proposed')}</span>
      </div>
    `).join('');
  } catch (err) {
    el.innerHTML = `<p style="color:var(--color-text-muted);font-size:0.875rem;">Could not load claims.</p>`;
    toast(`Claims load error: ${err.message}`, 'warning');
  }
}

async function loadSystemStatus(container) {
  const [leanRes, apiRes] = await Promise.allSettled([
    api.leanStatus(),
    fetch('/api/status').then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))),
  ]);

  const leanEl = container.querySelector('#lean-status');
  if (leanRes.status === 'fulfilled') {
    const v = leanRes.value;
    const ok = v?.available ?? v?.status === 'ok' ?? v?.lean4 ?? false;
    leanEl.innerHTML = ok
      ? `<span style="color:var(--color-verified-text);">Available</span>`
      : `<span style="color:var(--color-contested-text);">${escHtml(String(v?.status ?? 'Unavailable'))}</span>`;
  } else {
    leanEl.innerHTML = `<span style="color:var(--color-text-muted);">Unavailable</span>`;
  }

  const apiEl = container.querySelector('#api-version');
  if (apiRes.status === 'fulfilled') {
    const v = apiRes.value;
    apiEl.textContent = v?.version ?? v?.api_version ?? 'Running';
  } else {
    apiEl.innerHTML = `<span style="color:var(--color-text-muted);">Unknown</span>`;
  }
}

function maybeShowWelcome(container) {
  const entities = container.querySelector('#stat-entities').textContent;
  const claims   = container.querySelector('#stat-claims').textContent;
  if (entities === '0' || entities === '—' || claims === '0' || claims === '—') {
    container.querySelector('#welcome-msg').style.display = 'block';
  }
}

function trustLevel(score) {
  if (score > 0.7) return 'high';
  if (score > 0.4) return 'mid';
  return 'low';
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
