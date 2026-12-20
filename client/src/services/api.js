import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL || '/api';

const api = axios.create({
  baseURL,
  withCredentials: true,
  timeout: 15000
});

let cachedCsrfToken = null;
const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);

function readCookie(name) {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function clearCachedCsrfToken() {
  cachedCsrfToken = null;
}

api.interceptors.response.use((response) => {
  const headerToken = response.headers?.['x-csrf-token'];
  if (headerToken) {
    cachedCsrfToken = headerToken;
  }
  return response;
});

api.interceptors.request.use(async (config) => {
  const method = (config.method || 'get').toLowerCase();
  if (MUTATING_METHODS.has(method)) {
    let token = readCookie('flowops_csrf') || cachedCsrfToken;
    if (!token && !String(config.url || '').includes('/auth/csrf')) {
      try {
        const res = await axios.get(`${baseURL}/auth/csrf`, { withCredentials: true });
        token = res.headers?.['x-csrf-token'] || res.data?.data?.csrfToken || readCookie('flowops_csrf');
        if (token) cachedCsrfToken = token;
      } catch {
        // Proceed; server will enforce CSRF if session cookie is present
      }
    }
    if (token) {
      config.headers['X-CSRF-Token'] = token;
    }
  }
  return config;
});

export function extractErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return err?.response?.data?.message || err?.message || fallback;
}

export default api;
