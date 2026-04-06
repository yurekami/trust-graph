import { api, toast } from '../api.js';

const ENTITY_TYPES = [
  'theorem', 'definition', 'lemma', 'conjecture',
  'construction', 'dataset', 'method', 'result',
];

const CLAIM_STATUSES = [
  'proposed', 'under_review', 'verified', 'contested', 'refuted',
];

const TYPE_COLORS = {
  theorem: '#1d4ed8',
  definition: '#7c3aed',
  lemma: '#4338ca',
  conjecture: '#0891b2',
  construction: '#15803d',
  dataset: '#0f766e',
  method: '#c2410c',
  result: '#be185d',
};

const STATUS_COLORS = {
  proposed: '#4b5563',
  under_review: '#1d4ed8',
  verified: '#15803d',
  contested: '#b45309',
  refuted: '#b91c1c',
};

export async function render(container) {
  container.innerHTML = buildPageShell();
  injectStyles();

  // State
  const state = {
    entities: [],
    selectedEntityId: null,
    claims: [],
    typeFilter: '',
    statusFilter: '',
  };

  // DOM refs — queried within container to avoid collisions with other pages
  const searchInput   = container.querySelector('#entity-search-input');
  const searchBtn     = container.querySelector('#entity-search-btn');
  const typeFilter    = container.querySelector('#type-filter');
  const newEntityBtn  = container.querySelector('#new-entity-btn');
  const entityDialog  = container.querySelector('#entity-dialog');
  const entityForm    = container.querySelector('#entity-form');
  const entityList    = container.querySelector('#entity-list');
  const claimsSection = container.querySelector('#claims-section');
  const claimsList    = container.querySelector('#claims-list');
  const claimsStatusFilter = container.querySelector('#claims-status-filter');
  const newClaimBtn   = container.querySelector('#new-claim-btn');
  const claimDialog   = container.querySelector('#claim-dialog');
  const claimForm     = container.querySelector('#claim-form');

  // Cancel buttons (two per dialog due to header + footer placement)
  container.querySelectorAll('.cancel-entity-btn').forEach(btn =>
    btn.addEventListener('click', () => entityDialog.close()));
  container.querySelectorAll('.cancel-claim-btn').forEach(btn =>
    btn.addEventListener('click', () => claimDialog.close()));

  // Search
  searchBtn.addEventListener('click', async () => {
    const q = searchInput.value.trim();
    if (!q) {
      await loadEntities();
      return;
    }
    try {
      state.entities = await api.searchEntities(q);
      renderEntityList();
    } catch (err) {
      toast('Search failed: ' + err.message, 'error');
    }
  });
  searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') searchBtn.click(); });

  // Type filter
  typeFilter.addEventListener('change', () => {
    state.typeFilter = typeFilter.value;
    renderEntityList();
  });

  // Claims status filter
  claimsStatusFilter.addEventListener('change', () => {
    state.statusFilter = claimsStatusFilter.value;
    renderClaimsList();
  });

  // New entity dialog
  newEntityBtn.addEventListener('click', () => { entityForm.reset(); entityDialog.showModal(); });

  entityForm.addEventListener('submit', async e => {
    e.preventDefault();
    const data = collectEntityForm(entityForm);
    try {
      await api.createEntity(data);
      toast('Entity created', 'success');
      entityDialog.close();
      await loadEntities();
    } catch (err) {
      toast('Failed to create entity: ' + err.message, 'error');
    }
  });

  // New claim dialog
  newClaimBtn.addEventListener('click', () => {
    claimForm.reset();
    claimForm.querySelector('#claim-entity-id').value = state.selectedEntityId || '';
    claimDialog.showModal();
  });

  claimForm.addEventListener('submit', async e => {
    e.preventDefault();
    const data = collectClaimForm(claimForm);
    try {
      await api.createClaim(data);
      toast('Claim created', 'success');
      claimDialog.close();
      await loadClaimsFor(state.selectedEntityId);
    } catch (err) {
      toast('Failed to create claim: ' + err.message, 'error');
    }
  });

  // Initial load
  await loadEntities();

  // ── helpers ─────────────────────────────────────────────────────────────────

  async function loadEntities() {
    try {
      state.entities = await api.listEntities();
      renderEntityList();
    } catch (err) {
      entityList.innerHTML = '<p class="empty-state">Failed to load entities.</p>';
      toast('Load error: ' + err.message, 'warning');
    }
  }

  function renderEntityList() {
    const visible = state.typeFilter
      ? state.entities.filter(e => e.type === state.typeFilter)
      : state.entities;

    if (!visible.length) {
      entityList.innerHTML = '<p class="empty-state">No entities found.</p>';
      return;
    }

    entityList.innerHTML = visible.map(buildEntityCard).join('');

    entityList.querySelectorAll('.entity-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('a')) return; // let source-paper links pass through
        selectEntity(card.dataset.id);
      });
      card.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectEntity(card.dataset.id);
        }
      });
    });
  }

  function selectEntity(id) {
    state.selectedEntityId = id;
    container.querySelectorAll('.entity-card').forEach(c =>
      c.classList.toggle('selected', c.dataset.id === id));
    loadClaimsFor(id);
  }

  async function loadClaimsFor(entityId) {
    claimsSection.hidden = false;
    const entity = state.entities.find(e => e.id === entityId);
    container.querySelector('#claims-entity-name').textContent = entity ? entity.name : entityId;
    try {
      state.claims = await api.listClaims({ entity_id: entityId });
      renderClaimsList();
    } catch (err) {
      claimsList.innerHTML = '<p class="empty-state">Failed to load claims.</p>';
      toast('Claims load error: ' + err.message, 'warning');
    }
  }

  function renderClaimsList() {
    const visible = state.statusFilter
      ? state.claims.filter(c => c.status === state.statusFilter)
      : state.claims;

    if (!visible.length) {
      claimsList.innerHTML = '<p class="empty-state">No claims for this entity.</p>';
      return;
    }
    claimsList.innerHTML = visible.map(buildClaimCard).join('');
  }
}

// ── Card builders ──────────────────────────────────────────────────────────────

function buildEntityCard(entity) {
  const color  = TYPE_COLORS[entity.type] || '#4b5563';
  const desc   = (entity.description || '').length > 160
    ? entity.description.slice(0, 157) + '…'
    : (entity.description || '');
  const tags   = (entity.tags || []).map(t =>
    `<span class="tag">${escHtml(t)}</span>`).join('');
  const source = entity.source_paper
    ? `<a class="source-link" href="https://doi.org/${escHtml(entity.source_paper)}"
           target="_blank" rel="noopener noreferrer">${escHtml(entity.source_paper)}</a>`
    : '';

  return `
<article class="entity-card" role="listitem" tabindex="0"
         data-id="${escHtml(entity.id)}" aria-label="${escHtml(entity.name)}">
  <div class="card-header">
    <span class="type-badge" style="background:${color}">${escHtml(entity.type)}</span>
    <strong class="entity-name">${escHtml(entity.name)}</strong>
  </div>
  <p class="entity-desc">${escHtml(desc)}</p>
  ${tags ? `<div class="tag-list">${tags}</div>` : ''}
  ${source ? `<div class="entity-source">${source}</div>` : ''}
  <div class="entity-meta"><small>ID: <code>${escHtml(entity.id)}</code></small></div>
</article>`;
}

function buildClaimCard(claim) {
  const color  = STATUS_COLORS[claim.status] || '#4b5563';
  const formal = claim.formal_statement
    ? `<details class="formal-details">
         <summary>Formal statement</summary>
         <pre>${escHtml(claim.formal_statement)}</pre>
       </details>`
    : '';

  return `
<article class="claim-card" role="listitem" data-id="${escHtml(claim.id)}">
  <div class="card-header">
    <span class="status-badge" style="background:${color}">${escHtml(formatStatus(claim.status))}</span>
    <small class="claim-id">ID: <code>${escHtml(claim.id)}</code></small>
  </div>
  <p class="claim-statement">${escHtml(claim.statement)}</p>
  ${formal}
</article>`;
}

// ── Page shell ─────────────────────────────────────────────────────────────────

function buildPageShell() {
  const typeOptions   = ENTITY_TYPES.map(t =>
    `<option value="${t}">${capitalize(t)}</option>`).join('');
  const statusOptions = CLAIM_STATUSES.map(s =>
    `<option value="${s}">${formatStatus(s)}</option>`).join('');

  return `
<div class="page-entities">
  <div class="page-header">
    <h1>Entities &amp; Claims</h1>
    <button id="new-entity-btn">+ New Entity</button>
  </div>

  <section class="search-bar" aria-label="Search entities">
    <div class="input-row">
      <input type="search" id="entity-search-input" placeholder="Search entities…" aria-label="Search query" />
      <button id="entity-search-btn">Search</button>
    </div>
  </section>

  <section class="filter-bar" aria-label="Filter entities">
    <label for="type-filter">
      Type
      <select id="type-filter">
        <option value="">All types</option>
        ${typeOptions}
      </select>
    </label>
  </section>

  <div id="entity-list" class="entity-list" role="list" aria-label="Entity list">
    <p class="loading-placeholder">Loading entities…</p>
  </div>

  <section id="claims-section" class="claims-section" hidden>
    <div class="claims-header">
      <h2>Claims for <em id="claims-entity-name"></em></h2>
      <div class="claims-controls">
        <label for="claims-status-filter">
          Status
          <select id="claims-status-filter">
            <option value="">All statuses</option>
            ${statusOptions}
          </select>
        </label>
        <button id="new-claim-btn">+ New Claim</button>
      </div>
    </div>
    <div id="claims-list" class="claims-list" role="list" aria-label="Claims list"></div>
  </section>
</div>

<!-- Entity dialog -->
<dialog id="entity-dialog" aria-labelledby="entity-dialog-title">
  <article>
    <header>
      <button class="cancel-entity-btn close-btn" aria-label="Close">&times;</button>
      <strong id="entity-dialog-title">New Entity</strong>
    </header>
    <form id="entity-form">
      <label>
        Name <span aria-hidden="true">*</span>
        <input type="text" name="name" required placeholder="e.g. Fermat's Last Theorem" />
      </label>
      <label>
        Type <span aria-hidden="true">*</span>
        <select name="type" required>
          <option value="" disabled selected>Select type…</option>
          ${typeOptions}
        </select>
      </label>
      <label>
        Description <span aria-hidden="true">*</span>
        <textarea name="description" required rows="3" placeholder="Brief description"></textarea>
      </label>
      <label>
        Formal statement <small>(optional)</small>
        <textarea name="formal_statement" rows="3" placeholder="Lean/Isabelle formal statement"></textarea>
      </label>
      <label>
        Source paper <small>(DOI or arXiv ID, optional)</small>
        <input type="text" name="source_paper" placeholder="e.g. 10.1234/example" />
      </label>
      <label>
        Tags <small>(comma-separated, optional)</small>
        <input type="text" name="tags" placeholder="e.g. algebra, number-theory" />
      </label>
      <footer>
        <button type="button" class="secondary cancel-entity-btn">Cancel</button>
        <button type="submit">Create Entity</button>
      </footer>
    </form>
  </article>
</dialog>

<!-- Claim dialog -->
<dialog id="claim-dialog" aria-labelledby="claim-dialog-title">
  <article>
    <header>
      <button class="cancel-claim-btn close-btn" aria-label="Close">&times;</button>
      <strong id="claim-dialog-title">New Claim</strong>
    </header>
    <form id="claim-form">
      <input type="hidden" id="claim-entity-id" name="entity_id" />
      <label>
        Statement <span aria-hidden="true">*</span>
        <textarea name="statement" required rows="3" placeholder="Natural language assertion"></textarea>
      </label>
      <label>
        Formal statement <small>(optional)</small>
        <textarea name="formal_statement" rows="3" placeholder="Lean/Isabelle formal version"></textarea>
      </label>
      <label>
        Depends on <small>(comma-separated claim IDs, optional)</small>
        <input type="text" name="depends_on" placeholder="e.g. abc123, def456" />
      </label>
      <footer>
        <button type="button" class="secondary cancel-claim-btn">Cancel</button>
        <button type="submit">Create Claim</button>
      </footer>
    </form>
  </article>
</dialog>`;
}

// ── Utilities ──────────────────────────────────────────────────────────────────

function collectEntityForm(form) {
  const fd  = new FormData(form);
  const raw = Object.fromEntries(fd.entries());
  return {
    name:             raw.name.trim(),
    type:             raw.type,
    description:      raw.description.trim(),
    formal_statement: raw.formal_statement?.trim() || null,
    source_paper:     raw.source_paper?.trim()     || null,
    tags:             raw.tags
      ? raw.tags.split(',').map(t => t.trim()).filter(Boolean)
      : [],
  };
}

function collectClaimForm(form) {
  const fd  = new FormData(form);
  const raw = Object.fromEntries(fd.entries());
  return {
    entity_id:        raw.entity_id,
    statement:        raw.statement.trim(),
    formal_statement: raw.formal_statement?.trim() || null,
    depends_on:       raw.depends_on
      ? raw.depends_on.split(',').map(s => s.trim()).filter(Boolean)
      : [],
  };
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatStatus(status) {
  return String(status).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function injectStyles() {
  if (document.getElementById('entities-page-styles')) return;
  const style = document.createElement('style');
  style.id = 'entities-page-styles';
  style.textContent = `
    .page-entities { max-width: 900px; margin: 0 auto; }
    .search-bar { margin-bottom: 1rem; }
    .input-row { display: flex; gap: 0.5rem; }
    .input-row input { flex: 1; }
    .filter-bar { margin-bottom: 1.5rem; }
    .entity-list { display: grid; gap: 0.75rem; }
    .entity-card {
      cursor: pointer;
      border: 1px solid var(--pico-muted-border-color, #444);
      border-radius: 0.5rem;
      padding: 1rem;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .entity-card:hover,
    .entity-card:focus { border-color: var(--pico-primary, #1095c1); outline: none; }
    .entity-card.selected {
      border-color: var(--pico-primary, #1095c1);
      box-shadow: 0 0 0 2px var(--pico-primary, #1095c1);
    }
    .card-header { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.5rem; }
    .entity-name  { font-size: 1rem; }
    .entity-desc  { font-size: 0.875rem; color: var(--pico-muted-color, #9ca3af); margin: 0.25rem 0; }
    .entity-source { font-size: 0.8rem; margin-top: 0.4rem; }
    .entity-meta  { font-size: 0.75rem; color: var(--pico-muted-color, #6b7280); margin-top: 0.4rem; }
    .tag-list { display: flex; flex-wrap: wrap; gap: 0.25rem; margin-top: 0.4rem; }
    .tag { font-size: 0.7rem; padding: 0.1rem 0.45rem; border-radius: 9999px; background: var(--pico-secondary-background, #2d3748); }
    .type-badge, .status-badge {
      display: inline-block; font-size: 0.68rem; font-weight: 700;
      padding: 0.15rem 0.5rem; border-radius: 9999px;
      text-transform: uppercase; letter-spacing: 0.04em; color: #fff;
    }
    .claims-section { margin-top: 2.5rem; }
    .claims-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; }
    .claims-controls { display: flex; gap: 0.75rem; align-items: flex-end; flex-wrap: wrap; }
    .claims-list { display: grid; gap: 0.6rem; }
    .claim-card {
      border: 1px solid var(--pico-muted-border-color, #444);
      border-radius: 0.4rem;
      padding: 0.875rem;
    }
    .claim-statement { margin: 0.4rem 0; }
    .claim-id { color: var(--pico-muted-color, #6b7280); }
    .formal-details summary { font-size: 0.8rem; cursor: pointer; color: var(--pico-muted-color, #9ca3af); }
    .formal-details pre { font-size: 0.75rem; overflow-x: auto; }
    .empty-state, .loading-placeholder { color: var(--pico-muted-color, #9ca3af); font-style: italic; }
    .close-btn { float: right; background: none; border: none; font-size: 1.4rem; cursor: pointer; padding: 0; line-height: 1; }
    dialog article { max-height: 90vh; overflow-y: auto; }
    .source-link { word-break: break-all; font-size: 0.8rem; }
  `;
  document.head.appendChild(style);
}
