// Base API client for the Scientific Trust Graph
const API_BASE = '/api';

export const api = {
  // Entities
  async createEntity(data) { return post('/entities', data); },
  async listEntities(params) { return get('/entities', params); },
  async getEntity(id) { return get(`/entities/${id}`); },
  async searchEntities(q) { return get('/entities/search', { q }); },

  // Claims
  async createClaim(data) { return post('/claims', data); },
  async listClaims(params) { return get('/claims', params); },
  async getClaim(id) { return get(`/claims/${id}`); },

  // Trust
  async addSignal(claimId, data) { return post(`/claims/${claimId}/signals`, data); },
  async getTrustCloud(claimId) { return get(`/claims/${claimId}/trust`); },
  async addProvenance(claimId, data) { return post(`/claims/${claimId}/provenance`, data); },
  async getDependencies(claimId) { return get(`/claims/${claimId}/dependencies`); },
  async getDependents(claimId) { return get(`/claims/${claimId}/dependents`); },

  // Blueprints
  async submitBlueprint(data) { return post('/blueprints/', data); },
  async formalizeBlueprint(id) { return post(`/blueprints/${id}/formalize`); },
  async getCanonicalizationQueue() { return get('/blueprints/canonization/queue'); },
  async submitCanonicalization(data) { return post('/blueprints/canonization/submit', data); },

  // Search
  async runSearch(data) { return post('/search/constructions', data); },
  async getLineage(id) { return get(`/search/constructions/${id}/lineage`); },

  // Lean
  async verifyLean(data) { return post('/lean/verify', data); },
  async leanStatus() { return get('/lean/status'); },

  // Crypto
  async generateKeys() { return post('/crypto/keys/generate'); },
  async signProvenance(data) { return post('/crypto/sign/provenance', data); },
  async verifyProvenance(data) { return post('/crypto/verify/provenance', data); },

  // Stream
  async streamStatus() { return get('/stream/status'); },
  async injectEvent(data) { return post('/events', data); },

  // WebSocket
  connectAttentionStream(researcherId, onMessage) {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/ws/attention/${researcherId}`);
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onerror = (e) => console.error('WebSocket error:', e);
    return ws;
  },
};

async function get(path, params) {
  const url = new URL(API_BASE + path, location.origin);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v != null) url.searchParams.set(k, v);
    });
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function post(path, data) {
  const res = await fetch(API_BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

// Toast notifications
export function toast(message, type = 'info') {
  const container = document.getElementById('toast-container') || createToastContainer();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function createToastContainer() {
  const c = document.createElement('div');
  c.id = 'toast-container';
  document.body.appendChild(c);
  return c;
}
