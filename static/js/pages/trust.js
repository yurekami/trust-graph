import { api, toast } from '../api.js';

const SIGNAL_TYPES = [
  'formal_proof', 'peer_review', 'replication', 'refutation',
  'annotation', 'citation', 'computation', 'cryptographic',
];

const SIGNAL_COLORS = {
  formal_proof:  '#15803d',
  peer_review:   '#1d4ed8',
  replication:   '#0f766e',
  refutation:    '#b91c1c',
  annotation:    '#6b7280',
  citation:      '#7c3aed',
  computation:   '#b45309',
  cryptographic: '#c2410c',
};

const PROVENANCE_COLORS = {
  human_authored:        '#1d4ed8',
  ai_generated:          '#7c3aed',
  ai_assisted:           '#0891b2',
  formally_verified:     '#15803d',
  computationally_verified: '#b45309',
  cryptographically_signed: '#92400e',
};

export async function render(container) {
  container.innerHTML = buildPageShell();
  injectStyles();

  // Chart instances — destroyed and recreated on each load
  let radarChart    = null;
  let timelineChart = null;

  const claimInput   = container.querySelector('#trust-claim-id');
  const loadBtn      = container.querySelector('#load-trust-btn');
  const trustResult  = container.querySelector('#trust-result');
  const signalForm   = container.querySelector('#signal-form');
  const addSignalSection = container.querySelector('#add-signal-section');
  const depsSection  = container.querySelector('#deps-section');
  const provSection  = container.querySelector('#prov-section');

  let currentClaimId = null;

  // Load trust cloud on button click
  loadBtn.addEventListener('click', async () => {
    const id = claimInput.value.trim();
    if (!id) { toast('Enter a claim ID', 'warning'); return; }
    await loadTrustCloud(id);
  });

  claimInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') loadBtn.click();
  });

  // Add signal form
  signalForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (!currentClaimId) return;
    const data = collectSignalForm(signalForm);
    try {
      await api.addSignal(currentClaimId, data);
      toast('Signal added', 'success');
      signalForm.reset();
      await loadTrustCloud(currentClaimId);
    } catch (err) {
      toast('Failed to add signal: ' + err.message, 'error');
    }
  });

  async function loadTrustCloud(claimId) {
    currentClaimId = claimId;
    trustResult.innerHTML   = '<p class="loading-placeholder">Loading trust data…</p>';
    addSignalSection.hidden = true;
    depsSection.hidden      = true;
    provSection.hidden      = true;

    try {
      const [cloud, claim, deps, dependents] = await Promise.allSettled([
        api.getTrustCloud(claimId),
        api.getClaim(claimId),
        api.getDependencies(claimId),
        api.getDependents(claimId),
      ]);

      if (cloud.status === 'rejected') {
        trustResult.innerHTML = '<p class="empty-state">Failed to load trust cloud.</p>';
        toast('Trust load error: ' + cloud.reason.message, 'error');
        return;
      }

      const cloudData  = cloud.value;
      const claimData  = claim.status === 'fulfilled' ? claim.value : null;
      const depsData   = deps.status   === 'fulfilled' ? deps.value   : [];
      const depsByData = dependents.status === 'fulfilled' ? dependents.value : [];

      renderTrustCloud(cloudData, claimData);
      renderCharts(cloudData);
      renderDeps(depsData, depsByData);
      renderProvenance(claimData);

      addSignalSection.hidden = false;
      depsSection.hidden      = false;
      provSection.hidden      = false;
    } catch (err) {
      trustResult.innerHTML = '<p class="empty-state">Failed to load trust data.</p>';
      toast('Unexpected error: ' + err.message, 'error');
    }
  }

  function renderTrustCloud(cloud, claim) {
    const score     = cloud.composite_score ?? 0;
    const scoreClass = score > 0.7 ? 'score-high' : score > 0.4 ? 'score-mid' : 'score-low';
    const pct       = Math.round(score * 100);
    const signals   = cloud.signals ?? [];

    const verifiedIcon = cloud.formal_verified
      ? '<span class="verified-badge verified-yes" title="Formally verified">&#10003; Formally Verified</span>'
      : '<span class="verified-badge verified-no"  title="Not formally verified">&#10007; Not Formally Verified</span>';

    const signalRows = signals.length
      ? signals.map(s => buildSignalRow(s)).join('')
      : '<tr><td colspan="5" class="empty-state">No signals yet.</td></tr>';

    trustResult.innerHTML = `
<div class="trust-cloud-view">
  <div class="trust-header">
    <div>
      <h2 style="margin:0">Trust Cloud</h2>
      ${claim ? `<p class="claim-stmt">${escHtml(claim.statement)}</p>` : ''}
      <code class="claim-id-display">${escHtml(currentClaimId)}</code>
    </div>
    <div class="score-block">
      <div class="composite-score ${scoreClass}">${pct}<span class="score-unit">%</span></div>
      <div class="score-meter" role="meter" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="score-fill ${scoreClass}" style="width:${pct}%"></div>
      </div>
      <div class="score-indicators">
        ${verifiedIcon}
        <span class="indicator" title="Replications">&#x1F501; ${cloud.replication_count ?? 0} replications</span>
        <span class="indicator refut-indicator" title="Refutations">&#9888; ${cloud.refutation_count ?? 0} refutations</span>
      </div>
    </div>
  </div>

  <div class="charts-row">
    <div class="chart-panel">
      <h3>Signal Breakdown</h3>
      <canvas id="trust-radar" aria-label="Signal breakdown radar chart" style="max-height:280px;"></canvas>
    </div>
    <div class="chart-panel">
      <h3>Signal Timeline</h3>
      <canvas id="trust-timeline" aria-label="Signal timeline chart" style="max-height:280px;"></canvas>
    </div>
  </div>

  <h3>Signals (${signals.length})</h3>
  <div class="table-wrap">
    <table class="signal-table">
      <thead>
        <tr>
          <th>Type</th>
          <th>Source</th>
          <th>Confidence</th>
          <th>Evidence</th>
          <th>Timestamp</th>
        </tr>
      </thead>
      <tbody>${signalRows}</tbody>
    </table>
  </div>
</div>`;
  }

  function renderCharts(cloud) {
    const signals = cloud.signals ?? [];

    // Destroy old chart instances to avoid "Canvas is already in use" errors
    if (radarChart)    { radarChart.destroy();    radarChart    = null; }
    if (timelineChart) { timelineChart.destroy(); timelineChart = null; }

    const radarCanvas    = container.querySelector('#trust-radar');
    const timelineCanvas = container.querySelector('#trust-timeline');
    if (typeof window.Chart === 'undefined') return;

    // Radar — avg confidence per signal type
    const radarLabels = SIGNAL_TYPES.map(t => t.replace(/_/g, ' '));
    const radarData   = SIGNAL_TYPES.map(type => {
      const matching = signals.filter(s => s.signal_type === type);
      if (!matching.length) return 0;
      return matching.reduce((sum, s) => sum + (s.confidence ?? 0), 0) / matching.length;
    });

    radarChart = new window.Chart(radarCanvas, {
      type: 'radar',
      data: {
        labels: radarLabels,
        datasets: [{
          label: 'Avg confidence',
          data: radarData,
          backgroundColor: 'rgba(16, 149, 193, 0.2)',
          borderColor: '#1095c1',
          pointBackgroundColor: '#1095c1',
        }],
      },
      options: {
        responsive: true,
        scales: {
          r: {
            min: 0, max: 1,
            ticks: { color: '#9ca3af', stepSize: 0.2 },
            grid: { color: '#374151' },
            pointLabels: { color: '#f3f4f6', font: { size: 11 } },
          },
        },
        plugins: { legend: { labels: { color: '#f3f4f6' } } },
      },
    });

    // Timeline — cumulative confidence over time
    const sorted = [...signals].sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    let cumulative = 0;
    const timeLabels = [];
    const timeData   = [];
    sorted.forEach(s => {
      cumulative += s.confidence ?? 0;
      timeLabels.push(formatDate(s.timestamp));
      timeData.push(+cumulative.toFixed(3));
    });

    timelineChart = new window.Chart(timelineCanvas, {
      type: 'line',
      data: {
        labels: timeLabels,
        datasets: [{
          label: 'Cumulative confidence',
          data: timeData,
          borderColor: '#4ade80',
          backgroundColor: 'rgba(74, 222, 128, 0.1)',
          fill: true,
          tension: 0.3,
          pointRadius: 4,
          pointBackgroundColor: '#4ade80',
        }],
      },
      options: {
        responsive: true,
        scales: {
          x: { ticks: { color: '#9ca3af', maxRotation: 45 }, grid: { color: '#374151' } },
          y: { ticks: { color: '#9ca3af' }, grid: { color: '#374151' }, beginAtZero: true },
        },
        plugins: { legend: { labels: { color: '#f3f4f6' } } },
      },
    });
  }

  function renderDeps(deps, dependents) {
    const depsList  = container.querySelector('#deps-list');
    const dependentsList = container.querySelector('#dependents-list');

    depsList.innerHTML = deps.length
      ? deps.map(c => buildLinkedClaim(c)).join('')
      : '<p class="empty-state">No dependencies.</p>';

    dependentsList.innerHTML = dependents.length
      ? dependents.map(c => buildLinkedClaim(c)).join('')
      : '<p class="empty-state">Nothing depends on this claim.</p>';
  }

  function buildLinkedClaim(claim) {
    const statusColor = STATUS_COLORS[claim.status] || '#4b5563';
    return `
<article class="linked-claim" data-id="${escHtml(claim.id)}">
  <div class="card-header">
    <span class="status-badge" style="background:${statusColor}">${escHtml(formatStatus(claim.status))}</span>
    <code class="claim-id-small">${escHtml(claim.id)}</code>
    <button class="load-linked-btn secondary outline" data-id="${escHtml(claim.id)}">
      Load Trust Cloud
    </button>
  </div>
  <p class="claim-stmt-small">${escHtml(claim.statement)}</p>
</article>`;
  }

  function renderProvenance(claim) {
    const provList = container.querySelector('#prov-list');
    const entries  = claim?.provenance ?? [];

    if (!entries.length) {
      provList.innerHTML = '<p class="empty-state">No provenance recorded.</p>';
      return;
    }
    provList.innerHTML = entries.map(p => {
      const color = PROVENANCE_COLORS[p.type] || '#4b5563';
      return `
<article class="prov-entry">
  <div class="card-header">
    <span class="prov-badge" style="background:${color}">${escHtml(formatStatus(p.type))}</span>
    <strong>${escHtml(p.agent)}</strong>
    <small class="prov-time">${formatDate(p.timestamp)}</small>
  </div>
  <p class="prov-method">${escHtml(p.method)}</p>
</article>`;
    }).join('');
  }

  // Delegate clicks on "Load Trust Cloud" buttons inside dep lists
  container.addEventListener('click', e => {
    const btn = e.target.closest('.load-linked-btn');
    if (!btn) return;
    const id = btn.dataset.id;
    claimInput.value = id;
    loadTrustCloud(id);
    claimInput.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

// ── Signal table row ──────────────────────────────────────────────────────────

function buildSignalRow(signal) {
  const color      = SIGNAL_COLORS[signal.signal_type] || '#4b5563';
  const confidence = typeof signal.confidence === 'number'
    ? (signal.confidence * 100).toFixed(1) + '%'
    : '—';
  const evidence   = signal.evidence
    ? `<a href="${escHtml(signal.evidence)}" target="_blank" rel="noopener noreferrer">link</a>`
    : '—';

  return `
<tr>
  <td><span class="signal-badge" style="background:${color}">${escHtml(signal.signal_type)}</span></td>
  <td>${escHtml(signal.source)}</td>
  <td>${confidence}</td>
  <td>${evidence}</td>
  <td><time datetime="${escHtml(signal.timestamp)}">${formatDate(signal.timestamp)}</time></td>
</tr>`;
}

// ── Page shell ─────────────────────────────────────────────────────────────────

function buildPageShell() {
  const signalTypeOptions = SIGNAL_TYPES.map(t =>
    `<option value="${t}">${t.replace(/_/g, ' ')}</option>`).join('');

  return `
<div class="page-trust">
  <div class="page-header">
    <h1>Trust Cloud Viewer</h1>
  </div>

  <section class="claim-selector" aria-label="Load trust cloud">
    <div class="input-row">
      <label for="trust-claim-id" style="flex:1">
        Claim ID
        <input type="text" id="trust-claim-id" placeholder="Enter claim ID…" />
      </label>
      <button id="load-trust-btn" style="align-self:flex-end">Load Trust Cloud</button>
    </div>
  </section>

  <div id="trust-result"></div>

  <section id="add-signal-section" class="add-signal-section" hidden>
    <h2>Add Trust Signal</h2>
    <form id="signal-form" class="signal-form">
      <div class="form-row">
        <label>
          Signal type
          <select name="signal_type" required>
            <option value="" disabled selected>Select type…</option>
            ${signalTypeOptions}
          </select>
        </label>
        <label>
          Source
          <input type="text" name="source" required placeholder="Author, system, or DOI" />
        </label>
      </div>
      <div class="form-row">
        <label>
          Confidence
          <div class="slider-row">
            <input type="range" name="confidence" min="0" max="1" step="0.01" value="0.8"
                   id="confidence-slider"
                   oninput="document.getElementById('confidence-display').textContent = (+this.value*100).toFixed(0)+'%'" />
            <span id="confidence-display">80%</span>
          </div>
        </label>
        <label>
          Evidence <small>(URL or ID, optional)</small>
          <input type="text" name="evidence" placeholder="https://…" />
        </label>
      </div>
      <button type="submit">Add Signal</button>
    </form>
  </section>

  <section id="deps-section" class="deps-section" hidden>
    <h2>Dependency Graph</h2>
    <div class="deps-grid">
      <div>
        <h3>Depends on</h3>
        <div id="deps-list" class="linked-claims-list"></div>
      </div>
      <div>
        <h3>Depended on by</h3>
        <div id="dependents-list" class="linked-claims-list"></div>
      </div>
    </div>
  </section>

  <section id="prov-section" class="prov-section" hidden>
    <h2>Provenance Chain</h2>
    <div id="prov-list" class="prov-list"></div>
  </section>
</div>`;
}

// ── Utilities ──────────────────────────────────────────────────────────────────

const STATUS_COLORS = {
  proposed: '#4b5563',
  under_review: '#1d4ed8',
  verified: '#15803d',
  contested: '#b45309',
  refuted: '#b91c1c',
};

function collectSignalForm(form) {
  const fd  = new FormData(form);
  const raw = Object.fromEntries(fd.entries());
  return {
    signal_type: raw.signal_type,
    source:      raw.source.trim(),
    confidence:  parseFloat(raw.confidence),
    evidence:    raw.evidence?.trim() || null,
  };
}

function formatStatus(status) {
  return String(status ?? '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatDate(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function injectStyles() {
  if (document.getElementById('trust-page-styles')) return;
  const style = document.createElement('style');
  style.id = 'trust-page-styles';
  style.textContent = `
    .page-trust { max-width: 980px; margin: 0 auto; }
    .claim-selector { margin-bottom: 1.5rem; }
    .input-row { display: flex; gap: 0.75rem; align-items: flex-end; flex-wrap: wrap; }
    .input-row label { flex: 1; min-width: 200px; }

    /* Trust cloud view */
    .trust-cloud-view {}
    .trust-header { display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.5rem; }
    .claim-stmt { font-style: italic; color: var(--pico-muted-color, #9ca3af); margin: 0.25rem 0 0; max-width: 55ch; }
    .claim-id-display { font-size: 0.75rem; color: var(--pico-muted-color, #6b7280); }

    .score-block { text-align: right; }
    .composite-score { font-size: 3rem; font-weight: 800; line-height: 1; }
    .composite-score .score-unit { font-size: 1.25rem; vertical-align: super; }
    .score-high { color: #4ade80; }
    .score-mid  { color: #fbbf24; }
    .score-low  { color: #f87171; }
    .score-meter { height: 8px; background: #374151; border-radius: 4px; margin: 0.5rem 0; width: 180px; overflow: hidden; }
    .score-fill { height: 100%; border-radius: 4px; transition: width 0.4s ease; }
    .score-fill.score-high { background: #4ade80; }
    .score-fill.score-mid  { background: #fbbf24; }
    .score-fill.score-low  { background: #f87171; }
    .score-indicators { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.8rem; margin-top: 0.5rem; }
    .verified-badge { display: inline-block; padding: 0.1rem 0.5rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }
    .verified-yes { background: #15803d; color: #fff; }
    .verified-no  { background: #374151; color: #9ca3af; }
    .indicator { color: var(--pico-muted-color, #9ca3af); }
    .refut-indicator { color: #f87171; }

    .charts-row { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; margin: 1.5rem 0; }
    @media (max-width: 640px) { .charts-row { grid-template-columns: 1fr; } }
    .chart-panel { background: var(--pico-card-background-color, #1e2533); border-radius: 0.5rem; padding: 1rem; }
    .chart-panel h3 { margin: 0 0 0.75rem; font-size: 0.9rem; }

    /* Signal table */
    .table-wrap { overflow-x: auto; }
    .signal-table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
    .signal-table th, .signal-table td { padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--pico-muted-border-color, #374151); text-align: left; }
    .signal-table thead th { color: var(--pico-muted-color, #9ca3af); font-weight: 600; }
    .signal-badge, .status-badge, .prov-badge {
      display: inline-block; font-size: 0.68rem; font-weight: 700;
      padding: 0.15rem 0.5rem; border-radius: 9999px;
      text-transform: uppercase; letter-spacing: 0.04em; color: #fff;
      white-space: nowrap;
    }

    /* Add signal form */
    .add-signal-section { margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid var(--pico-muted-border-color, #374151); }
    .signal-form .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1rem; }
    @media (max-width: 560px) { .signal-form .form-row { grid-template-columns: 1fr; } }
    .slider-row { display: flex; align-items: center; gap: 0.75rem; }
    .slider-row input[type=range] { flex: 1; }

    /* Deps section */
    .deps-section { margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid var(--pico-muted-border-color, #374151); }
    .deps-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }
    @media (max-width: 600px) { .deps-grid { grid-template-columns: 1fr; } }
    .linked-claims-list { display: grid; gap: 0.6rem; }
    .linked-claim { border: 1px solid var(--pico-muted-border-color, #374151); border-radius: 0.4rem; padding: 0.75rem; }
    .card-header { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.4rem; }
    .claim-id-small { font-size: 0.72rem; color: var(--pico-muted-color, #6b7280); }
    .claim-stmt-small { font-size: 0.85rem; margin: 0; color: var(--pico-muted-color, #9ca3af); }
    .load-linked-btn { font-size: 0.75rem; padding: 0.15rem 0.6rem; margin-left: auto; }

    /* Provenance section */
    .prov-section { margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid var(--pico-muted-border-color, #374151); }
    .prov-list { display: grid; gap: 0.6rem; }
    .prov-entry { border: 1px solid var(--pico-muted-border-color, #374151); border-radius: 0.4rem; padding: 0.75rem; }
    .prov-time { color: var(--pico-muted-color, #6b7280); margin-left: auto; }
    .prov-method { font-size: 0.85rem; margin: 0.25rem 0 0; color: var(--pico-muted-color, #9ca3af); }

    .empty-state, .loading-placeholder { color: var(--pico-muted-color, #9ca3af); font-style: italic; }
  `;
  document.head.appendChild(style);
}
