import { api, toast } from '../api.js';

const API_BASE = '/api';

// ---------------------------------------------------------------------------
// Inline API helpers for inject (api.injectEvent path differs)
// ---------------------------------------------------------------------------

async function apiPost(path, data) {
  const res = await fetch(API_BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function apiGet(path, params) {
  const url = new URL(API_BASE + path, location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => { if (v != null) url.searchParams.set(k, String(v)); });
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function timeAgo(isoString) {
  const seconds = Math.floor((Date.now() - new Date(isoString)) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

const EVENT_TYPE_STYLES = {
  entity_added:          { bg: '#dbeafe', color: '#1d4ed8', label: 'Entity Added' },
  claim_added:           { bg: '#dcfce7', color: '#166534', label: 'Claim Added' },
  trust_signal_added:    { bg: '#fef9c3', color: '#854d0e', label: 'Trust Signal' },
  claim_status_changed:  { bg: '#f3e8ff', color: '#6b21a8', label: 'Status Changed' },
  recommendation:        { bg: '#fce7f3', color: '#9d174d', label: 'Recommendation' },
  heartbeat:             { bg: '#f1f5f9', color: '#64748b', label: 'Heartbeat' },
  status:                { bg: '#f1f5f9', color: '#64748b', label: 'Status' },
};

function getEventStyle(type) {
  return EVENT_TYPE_STYLES[type] ?? { bg: '#f1f5f9', color: '#374151', label: type ?? 'Event' };
}

// ---------------------------------------------------------------------------
// WebSocket state
// ---------------------------------------------------------------------------

let _ws = null;
let _eventsReceived = 0;
let _recsReceived = 0;
let _statusPollTimer = null;

function updateCounters() {
  const evEl = document.getElementById('stat-events');
  const recEl = document.getElementById('stat-recs');
  if (evEl) evEl.textContent = String(_eventsReceived);
  if (recEl) recEl.textContent = String(_recsReceived);
}

function updateConnectionStatus(state) {
  const el = document.getElementById('ws-status');
  const connectBtn = document.getElementById('connect-btn');
  const disconnectBtn = document.getElementById('disconnect-btn');
  if (!el) return;

  if (state === 'connected') {
    el.textContent = 'Connected';
    el.style.cssText = 'display:inline-block; width:10px; height:10px; border-radius:50%; background:#22c55e; margin-right:6px; vertical-align:middle;';
    if (connectBtn) connectBtn.disabled = true;
    if (disconnectBtn) disconnectBtn.disabled = false;
  } else if (state === 'connecting') {
    el.textContent = '';
    el.style.cssText = 'display:inline-block; width:10px; height:10px; border-radius:50%; background:#f59e0b; margin-right:6px; vertical-align:middle;';
    if (connectBtn) connectBtn.disabled = true;
    if (disconnectBtn) disconnectBtn.disabled = true;
  } else {
    el.textContent = '';
    el.style.cssText = 'display:inline-block; width:10px; height:10px; border-radius:50%; background:#ef4444; margin-right:6px; vertical-align:middle;';
    if (connectBtn) connectBtn.disabled = false;
    if (disconnectBtn) disconnectBtn.disabled = true;
  }

  const labelEl = document.getElementById('ws-status-label');
  if (labelEl) {
    labelEl.textContent = state === 'connected' ? 'Connected'
      : state === 'connecting' ? 'Connecting…'
      : 'Disconnected';
  }
}

// ---------------------------------------------------------------------------
// Feed rendering
// ---------------------------------------------------------------------------

function addToFeed(data) {
  _eventsReceived++;
  if (data.type === 'recommendation' || (data.payload && data.payload.relevance_score != null)) {
    _recsReceived++;
  }
  updateCounters();

  const feedList = document.getElementById('feed-list');
  if (!feedList) return;

  const placeholder = feedList.querySelector('.loading-placeholder');
  if (placeholder) placeholder.remove();

  const isRec = data.type === 'recommendation';
  const style = getEventStyle(data.type ?? data.event_type);
  const ts = data.timestamp ? timeAgo(data.timestamp) : new Date().toLocaleTimeString();

  let bodyHtml = '';
  if (isRec && data.payload) {
    const p = data.payload;
    const scoreColor = p.relevance_score >= 0.75 ? '#22c55e' : p.relevance_score >= 0.5 ? '#f59e0b' : '#ef4444';
    bodyHtml = `
      <div style="margin-top:6px; padding:8px; background:#fdf4ff; border-radius:6px; border:1px solid #e9d5ff;">
        <strong>Entity:</strong> <code>${escHtml(p.entity_id ?? '')}</code><br/>
        <div style="display:flex; align-items:center; gap:8px; margin:4px 0;">
          <div style="background:#e5e7eb; border-radius:4px; height:6px; flex:1; overflow:hidden;">
            <div style="width:${((p.relevance_score ?? 0) * 100).toFixed(0)}%; height:100%; background:${scoreColor};"></div>
          </div>
          <span style="font-size:0.8em; color:#6b7280;">${((p.relevance_score ?? 0) * 100).toFixed(0)}%</span>
        </div>
        ${p.reason ? `<p style="font-size:0.82em; color:#374151; margin:0;">${escHtml(p.reason)}</p>` : ''}
      </div>
    `;
  } else if (data.event_type || data.entity_id || data.claim_id) {
    const parts = [];
    if (data.entity_id) parts.push(`Entity: <code>${escHtml(data.entity_id)}</code>`);
    if (data.claim_id) parts.push(`Claim: <code>${escHtml(data.claim_id)}</code>`);
    if (parts.length) bodyHtml = `<div style="font-size:0.85em; margin-top:4px;">${parts.join(' &nbsp;|&nbsp; ')}</div>`;
  } else if (data.payload) {
    const summary = JSON.stringify(data.payload).slice(0, 100);
    bodyHtml = `<div style="font-size:0.82em; color:#6b7280; margin-top:4px;">${escHtml(summary)}</div>`;
  }

  const card = document.createElement('article');
  card.style.cssText = `
    background: ${isRec ? '#fdf4ff' : '#fff'};
    border: 1px solid ${isRec ? '#d8b4fe' : '#e5e7eb'};
    border-radius: 8px;
    padding: 10px 14px;
    margin-bottom: 8px;
    ${isRec ? 'box-shadow: 0 0 0 2px #a855f733;' : ''}
  `;
  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <span style="background:${style.bg}; color:${style.color}; font-size:0.75em; font-weight:600;
                   padding:2px 8px; border-radius:999px;">
        ${escHtml(style.label)}
      </span>
      <span style="font-size:0.75em; color:#9ca3af;">${escHtml(ts)}</span>
    </div>
    ${bodyHtml}
  `;

  feedList.prepend(card);

  while (feedList.children.length > 200) {
    feedList.lastElementChild?.remove();
  }
}

// ---------------------------------------------------------------------------
// Connection management
// ---------------------------------------------------------------------------

function connect(researcherId) {
  if (_ws) { _ws.close(); _ws = null; }
  updateConnectionStatus('connecting');

  _ws = api.connectAttentionStream(researcherId, (msg) => {
    addToFeed(msg);
  });

  _ws.onopen = () => {
    updateConnectionStatus('connected');
    toast('WebSocket connected', 'success');
  };

  _ws.onclose = () => {
    updateConnectionStatus('disconnected');
    _ws = null;
  };

  _ws.onerror = (e) => {
    updateConnectionStatus('disconnected');
    toast('WebSocket error', 'error');
  };
}

function disconnect() {
  if (_ws) { _ws.close(); _ws = null; }
  updateConnectionStatus('disconnected');
}

// ---------------------------------------------------------------------------
// Stats polling
// ---------------------------------------------------------------------------

function startStatusPolling() {
  if (_statusPollTimer) clearInterval(_statusPollTimer);
  _statusPollTimer = setInterval(async () => {
    try {
      const status = await api.streamStatus();
      const el = document.getElementById('stat-clients');
      if (el) el.textContent = String(status.connected_count ?? 0);
    } catch (_) { /* non-fatal */ }
  }, 10000);
}

function stopStatusPolling() {
  if (_statusPollTimer) { clearInterval(_statusPollTimer); _statusPollTimer = null; }
}

// ---------------------------------------------------------------------------
// Main render
// ---------------------------------------------------------------------------

export async function render(container) {
  _eventsReceived = 0;
  _recsReceived = 0;
  stopStatusPolling();
  if (_ws) { _ws.close(); _ws = null; }

  container.innerHTML = `
    <div class="page-header">
      <h1>Live Attention Feed</h1>
    </div>

    <div style="display:grid; grid-template-columns:1fr 260px; gap:1.5rem; align-items:start;">

      <!-- Main feed area -->
      <div>
        <!-- Connection panel -->
        <section style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; padding:1rem; margin-bottom:1rem;">
          <h2 style="margin:0 0 0.75rem; font-size:1em;">Connection</h2>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span id="ws-status"
                  style="display:inline-block; width:10px; height:10px; border-radius:50%; background:#ef4444;"></span>
            <span id="ws-status-label" style="font-size:0.85em; color:#374151; min-width:80px;">Disconnected</span>

            <select id="researcher-select" style="flex:1; min-width:160px;">
              <option value="">— Select researcher —</option>
            </select>

            <button id="connect-btn">Connect</button>
            <button id="disconnect-btn" class="secondary" disabled>Disconnect</button>
          </div>
        </section>

        <!-- Inject Event panel -->
        <section style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; padding:1rem; margin-bottom:1rem;">
          <h2 style="margin:0 0 0.75rem; font-size:1em;">Inject Test Event</h2>
          <form id="inject-form" style="display:grid; grid-template-columns:1fr 1fr auto; gap:8px; align-items:end;">
            <label style="font-size:0.85em;">Event type
              <select name="event_type">
                <option value="entity_added">entity_added</option>
                <option value="claim_added">claim_added</option>
                <option value="trust_signal_added">trust_signal_added</option>
                <option value="claim_status_changed">claim_status_changed</option>
              </select>
            </label>
            <label style="font-size:0.85em;">Entity ID
              <input type="text" name="entity_id" placeholder="Entity ID" />
            </label>
            <button type="submit">Inject</button>
          </form>
          <label style="font-size:0.85em; display:block; margin-top:8px;">Claim ID (optional)
            <input type="text" id="inject-claim-id" placeholder="Claim ID" style="width:100%;" />
          </label>
        </section>

        <!-- Live feed -->
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <h2 style="margin:0; font-size:1em;">Events</h2>
          <button id="clear-feed-btn" class="secondary" style="font-size:0.8em; padding:4px 10px;">Clear</button>
        </div>
        <div id="feed-list" aria-live="polite" aria-label="Live event feed"
             style="max-height:600px; overflow-y:auto;">
          <p class="loading-placeholder" style="text-align:center; padding:2rem;">
            Connect with a researcher to start streaming events.
          </p>
        </div>
      </div>

      <!-- Stats sidebar -->
      <aside style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; padding:1rem; position:sticky; top:1rem;">
        <h2 style="margin:0 0 1rem; font-size:1em;">Stats</h2>
        <dl style="margin:0; display:grid; gap:12px;">
          <div>
            <dt style="font-size:0.75em; color:#6b7280; text-transform:uppercase; letter-spacing:0.05em;">Connected Clients</dt>
            <dd style="margin:0; font-size:1.5em; font-weight:700;" id="stat-clients">—</dd>
          </div>
          <div>
            <dt style="font-size:0.75em; color:#6b7280; text-transform:uppercase; letter-spacing:0.05em;">Events Received</dt>
            <dd style="margin:0; font-size:1.5em; font-weight:700;" id="stat-events">0</dd>
          </div>
          <div>
            <dt style="font-size:0.75em; color:#6b7280; text-transform:uppercase; letter-spacing:0.05em;">Recommendations</dt>
            <dd style="margin:0; font-size:1.5em; font-weight:700;" id="stat-recs">0</dd>
          </div>
        </dl>
      </aside>

    </div>
  `;

  // Load researchers into dropdown
  try {
    const researchers = await apiGet('/researchers');
    const select = document.getElementById('researcher-select');
    if (select && researchers.length > 0) {
      researchers.forEach(r => {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = `${r.name}${r.affiliation ? ` (${r.affiliation})` : ''}`;
        select.appendChild(opt);
      });
    }
  } catch (_) { /* non-fatal if no researchers yet */ }

  // Connect button
  document.getElementById('connect-btn').addEventListener('click', () => {
    const select = document.getElementById('researcher-select');
    const id = select?.value?.trim();
    if (!id) { toast('Select a researcher first', 'warning'); return; }
    connect(id);
  });

  // Disconnect button
  document.getElementById('disconnect-btn').addEventListener('click', () => {
    disconnect();
    toast('Disconnected', 'info');
  });

  // Clear feed button
  document.getElementById('clear-feed-btn').addEventListener('click', () => {
    const feedList = document.getElementById('feed-list');
    if (feedList) feedList.innerHTML = '';
  });

  // Inject event form
  document.getElementById('inject-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const claimId = document.getElementById('inject-claim-id')?.value?.trim() || null;
    const data = {
      event_type: fd.get('event_type'),
      entity_id: (fd.get('entity_id') ?? '').trim() || null,
      claim_id: claimId,
    };
    try {
      await api.injectEvent(data);
      toast('Event injected', 'success');
    } catch (err) {
      toast(`Inject failed: ${err.message}`, 'error');
    }
  });

  // Initial stats fetch
  try {
    const status = await api.streamStatus();
    const el = document.getElementById('stat-clients');
    if (el) el.textContent = String(status.connected_count ?? 0);
  } catch (_) { /* non-fatal */ }

  startStatusPolling();

  // Cleanup on navigation
  const cleanup = () => {
    stopStatusPolling();
    if (_ws) { _ws.close(); _ws = null; }
    container.removeEventListener('disconnect', cleanup);
  };
  container.addEventListener('disconnect', cleanup);
}
