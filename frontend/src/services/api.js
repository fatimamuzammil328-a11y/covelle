// Backend URL comes from VITE_API_URL (set in Vercel). In dev it falls back to ""
// so the Vite proxy forwards /api to localhost:8000; a production build without
// the variable falls back to a local backend.
const API_BASE = (
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "" : "http://localhost:8000")
).replace(/\/$/, "");
const TOKEN_KEY = "wardrobe_auth_token";

export function resolveAssetUrl(url) {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("blob:") || url.startsWith("data:")) {
    return url;
  }
  return `${API_BASE}${url}`;
}

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setAuthToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(path, options = {}) {
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (res.ok && token) sessionStorage.removeItem("covelle_reauth");
  if (!res.ok) {
    // A stale sign-in (e.g. after the server restarts or switches database): clear it and reload once
    // so the app signs in again instead of failing every action.
    if (res.status === 401 && token && !path.startsWith("/api/auth/") && !sessionStorage.getItem("covelle_reauth")) {
      sessionStorage.setItem("covelle_reauth", "1");
      setAuthToken("");
      window.location.reload();
      return new Promise(() => {});
    }
    const err = new Error(data.detail || data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getHealth: () => request("/api/health"),

  sendContactMessage: (payload) =>
    request("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  register: (payload) =>
    request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  login: (payload) =>
    request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  demoLogin: () => request("/api/auth/demo", { method: "POST" }),
  verifyEmail: (payload) =>
    request("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  resendCode: (ticket) =>
    request("/api/auth/resend-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }),
    }),
  forgotPassword: (login) =>
    request("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login }),
    }),
  resetPassword: (payload) =>
    request("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getMe: () => request("/api/auth/me"),
  deleteAccount: () => request("/api/auth/account", { method: "DELETE" }),

  getItems: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request(`/api/items${suffix}`);
  },
  createItem: (payload) =>
    request("/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  uploadItemImage: (formData) =>
    request("/api/items/upload", {
      method: "POST",
      body: formData,
    }),
  retryItem: (itemId) =>
    request(`/api/items/${encodeURIComponent(itemId)}/retry`, {
      method: "POST",
    }),
  updateItem: (itemId, payload) =>
    request(`/api/items/${encodeURIComponent(itemId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  replaceItemPhoto: (itemId, formData) =>
    request(`/api/items/${encodeURIComponent(itemId)}/photo`, {
      method: "POST",
      body: formData,
    }),
  deleteItem: (itemId) =>
    request(`/api/items/${encodeURIComponent(itemId)}`, {
      method: "DELETE",
    }),

  getProfile: () => request("/api/profile"),
  uploadSelfieProfile: (formData) =>
    request("/api/profile/selfie", {
      method: "POST",
      body: formData,
    }),
  clearProfile: () => request("/api/profile", { method: "DELETE" }),

  getRecommendations: (payload) =>
    request("/api/recommendations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  scoreDraft: (payload) =>
    request("/api/planner/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getLooks: () => request("/api/looks"),
  saveLook: (payload) =>
    request("/api/looks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteLook: (lookId) =>
    request(`/api/looks/${encodeURIComponent(lookId)}`, {
      method: "DELETE",
    }),

  logWear: (payload) =>
    request("/api/wear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getTrends: (season = "Autumn") =>
    request(`/api/trends?season=${encodeURIComponent(season)}`),
  getReminders: () => request("/api/reminders"),
  checkReminders: () => request("/api/reminders/check", { method: "POST" }),
  scheduleReminder: (reminderId, scheduledFor) =>
    request(`/api/reminders/${encodeURIComponent(reminderId)}/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scheduled_for: scheduledFor || null }),
    }),
  dismissReminder: (reminderId) =>
    request(`/api/reminders/${encodeURIComponent(reminderId)}/dismiss`, {
      method: "POST",
    }),
  updateThreshold: (thresholdDays) =>
    request("/api/settings/threshold", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threshold_days: thresholdDays }),
    }),
};

function openServerSocket(token, onEvent, onStatusChange) {
  // Vercel functions cannot hold WebSockets; there live updates come from Supabase Realtime.
  if (/\.vercel\.app$/i.test(API_BASE.replace(/^https?:\/\//, "").split("/")[0])) return null;
  let wsUrl = "";
  if (API_BASE && API_BASE.startsWith("http")) {
    wsUrl = `${API_BASE.replace(/^http/, "ws")}/ws/sync?token=${encodeURIComponent(token)}`;
  } else {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    wsUrl = `${protocol}//${window.location.host}/ws/sync?token=${encodeURIComponent(token)}`;
  }

  let socket = null;
  try {
    socket = new WebSocket(wsUrl);
    socket.onopen = () => onStatusChange?.(true);
    socket.onclose = () => onStatusChange?.(false);
    socket.onerror = () => onStatusChange?.(false);
    socket.onmessage = (event) => {
      try {
        onEvent(JSON.parse(event.data));
      } catch {
        // ignore malformed frames
      }
    };
  } catch {
    return null;
  }
  return { close: () => socket.close() };
}

// Live updates: Supabase Realtime (instant, works on Vercel) when the backend
// reports a channel, otherwise the backend's own WebSocket.
export function openSyncSocket(token, onEvent, onStatusChange) {
  if (!token) return null;
  let closed = false;
  let inner = null;

  (async () => {
    let cfg = null;
    try {
      cfg = await request("/api/sync/config");
    } catch {
      cfg = null;
    }
    if (closed) return;
    if (cfg?.enabled) {
      try {
        const { RealtimeClient } = await import("@supabase/realtime-js");
        if (closed) return;
        const client = new RealtimeClient(`${cfg.url}/realtime/v1`, { params: { apikey: cfg.anon_key } });
        const channel = client.channel(cfg.topic);
        channel
          .on("broadcast", { event: "sync" }, (msg) => onEvent(msg.payload || {}))
          .subscribe((status) => onStatusChange?.(status === "SUBSCRIBED"));
        inner = {
          close: () => {
            client.removeChannel(channel);
            client.disconnect();
          },
        };
        return;
      } catch {
        // fall through to the server socket
      }
    }
    inner = openServerSocket(token, onEvent, onStatusChange);
  })();

  return {
    close: () => {
      closed = true;
      onStatusChange?.(false);
      try {
        inner?.close();
      } catch {
        // already closed
      }
    },
  };
}
