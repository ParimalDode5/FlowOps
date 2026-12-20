const CHANNEL_NAME = 'flowops_auth_sync';
const STORAGE_EVENT_KEY = 'flowops_session_event';

const tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Broadcasts session lifecycle events (LOGIN, LOGOUT, SESSION_UPDATED) across tabs
 * without ever transmitting JWTs or sensitive credentials.
 */
export function broadcastSessionEvent(type, userId = null) {
  const payload = {
    type,
    userId: userId ? String(userId) : null,
    senderId: tabId,
    ts: Date.now()
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors and use storage fallback
    }
  }

  // Storage event fallback notifies other tabs when BroadcastChannel is unavailable
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_EVENT_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota/storage access errors
    }
  }
}

export function subscribeSessionEvents(onEvent) {
  let channel = null;

  const handlePayload = (payload) => {
    if (!payload || payload.senderId === tabId) {
      return;
    }
    onEvent(payload);
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => handlePayload(event.data);
    } catch {
      channel = null;
    }
  }

  const handleStorage = (event) => {
    if (event.key !== STORAGE_EVENT_KEY || !event.newValue) {
      return;
    }
    try {
      const parsed = JSON.parse(event.newValue);
      handlePayload(parsed);
    } catch {
      // Ignore malformed storage events
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }

  return () => {
    if (channel) {
      channel.close();
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}
