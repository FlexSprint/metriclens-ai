const configured = import.meta.env.VITE_API_BASE_URL;
export const API_BASE = (configured !== undefined ? configured : (import.meta.env.DEV ? "http://127.0.0.1:8001" : "")).replace(/\/$/, "");

async function request(path, options = {}) {
  const resp = await fetch(`${API_BASE}${path}`, options);
  if (resp.status === 204) return null;
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    throw new Error(data?.detail || `Request failed (${resp.status})`);
  }
  return data;
}

export function fetchDatasets() {
  return request("/api/datasets");
}

export function loadSampleDataset() {
  return request("/api/datasets/sample", { method: "POST" });
}

export function uploadDatasetFile(file, name) {
  const form = new FormData();
  form.append("file", file);
  if (name) form.append("name", name);
  return request("/api/datasets/upload", { method: "POST", body: form });
}

export function fetchReport(datasetId) {
  return request(`/api/datasets/${datasetId}/report`);
}

export function fetchPreview(datasetId, limit = 30) {
  return request(`/api/datasets/${datasetId}?limit=${limit}`);
}

export function askAnalyst(datasetId, question) {
  return request(`/api/datasets/${datasetId}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
}

export function removeDataset(datasetId) {
  return request(`/api/datasets/${datasetId}`, { method: "DELETE" });
}

export function getExportUrl(datasetId) {
  return `${API_BASE}/api/datasets/${datasetId}/export`;
}
