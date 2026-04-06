const BASE = "/api";

async function get<T>(path: string, params?: Record<string, string | number | null | undefined>): Promise<T> {
  const url = new URL(BASE + path, location.origin);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v != null) url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function post<T>(path: string, data?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function put<T>(path: string, data?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

export const api = {
  // Entities
  createEntity: (data: unknown) => post("/entities", data),
  listEntities: (params?: Record<string, string | number | null>) => get("/entities", params),
  getEntity: (id: string) => get(`/entities/${id}`),
  searchEntities: (q: string) => get("/entities/search", { q }),

  // Claims
  createClaim: (data: unknown) => post("/claims", data),
  listClaims: (params?: Record<string, string | number | null>) => get("/claims", params),
  getClaim: (id: string) => get(`/claims/${id}`),

  // Trust
  addSignal: (claimId: string, data: unknown) => post(`/claims/${claimId}/signals`, data),
  getTrustCloud: (claimId: string) => get(`/claims/${claimId}/trust`),
  addProvenance: (claimId: string, data: unknown) => post(`/claims/${claimId}/provenance`, data),
  getDependencies: (claimId: string) => get(`/claims/${claimId}/dependencies`),
  getDependents: (claimId: string) => get(`/claims/${claimId}/dependents`),

  // Blueprints
  submitBlueprint: (data: unknown) => post("/blueprints/", data),
  formalizeBlueprint: (id: string) => post(`/blueprints/${id}/formalize`),
  getCanonQueue: () => get("/blueprints/canonization/queue"),
  submitCanon: (data: unknown) => post("/blueprints/canonization/submit", data),

  // Search
  runSearch: (data: unknown) => post("/search/constructions", data),
  getLineage: (id: string) => get(`/search/constructions/${id}/lineage`),

  // Lean
  verifyLean: (data: unknown) => post("/lean/verify", data),
  leanStatus: () => get("/lean/status"),

  // Crypto
  generateKeys: () => post("/crypto/keys/generate"),
  signProvenance: (data: unknown) => post("/crypto/sign/provenance", data),
  verifyProvenance: (data: unknown) => post("/crypto/verify/provenance", data),

  // Researchers
  createResearcher: (data: unknown) => post("/researchers", data),
  listResearchers: () => get("/researchers"),
  getResearcher: (id: string) => get(`/researchers/${id}`),
  updateExpertise: (id: string, data: unknown) => put(`/researchers/${id}/expertise`, data),
  recordReading: (id: string, entityId: string) => post(`/researchers/${id}/reading/${entityId}`),
  getRecommendations: (id: string) => get(`/researchers/${id}/recommendations`),
  getDigest: (id: string) => get(`/researchers/${id}/digest`),

  // Stream
  streamStatus: () => get("/stream/status"),
  injectEvent: (data: unknown) => post("/events", data),
  status: () => get("/status"),

  // WebSocket
  connectStream(researcherId: string, onMessage: (data: unknown) => void): WebSocket {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/ws/attention/${researcherId}`);
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    return ws;
  },
};
