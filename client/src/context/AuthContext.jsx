import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { getMeApi, loginApi, registerApi, logoutApi } from '../services/auth.service';
import { getNotificationsApi } from '../services/ops.service';
import { clearCachedCsrfToken } from '../services/api';
import { broadcastSessionEvent, subscribeSessionEvents } from '../utils/sessionSync';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [membership, setMembership] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const currentUserIdRef = useRef(null);
  const syncInFlightRef = useRef(false);

  useEffect(() => {
    currentUserIdRef.current = user?._id ? String(user._id) : null;
  }, [user]);

  const refreshUnreadCount = useCallback(async () => {
    try {
      const data = await getNotificationsApi({ limit: 5 });
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ignore silent background notification count errors
    }
  }, []);

  const clearLocalSession = useCallback(() => {
    clearCachedCsrfToken();
    currentUserIdRef.current = null;
    setUser(null);
    setOrganization(null);
    setMembership(null);
    setUnreadCount(0);
  }, []);

  const refreshSession = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    try {
      const data = await getMeApi();
      setUser(data.user);
      setOrganization(data.organization);
      setMembership(data.membership);
      if (data.organization && data.membership) {
        await refreshUnreadCount();
      }
    } catch {
      clearLocalSession();
    } finally {
      syncInFlightRef.current = false;
      setLoading(false);
    }
  }, [refreshUnreadCount, clearLocalSession]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    return subscribeSessionEvents((event) => {
      if (event.type === 'LOGOUT') {
        clearLocalSession();
        return;
      }

      if (event.type === 'LOGIN' || event.type === 'SESSION_UPDATED') {
        const incomingUserId = event.userId ? String(event.userId) : null;
        if (incomingUserId !== currentUserIdRef.current || !currentUserIdRef.current) {
          refreshSession();
        }
      }
    });
  }, [clearLocalSession, refreshSession]);

  const login = async (credentials) => {
    const data = await loginApi(credentials);
    setUser(data.user);
    setOrganization(data.organization);
    setMembership(data.membership);
    if (data.organization) {
      await refreshUnreadCount();
    }
    broadcastSessionEvent('LOGIN', data.user?._id);
    return data;
  };

  const register = async (payload) => {
    const data = await registerApi(payload);
    setUser(data.user);
    setOrganization(data.organization);
    setMembership(data.membership);
    broadcastSessionEvent('LOGIN', data.user?._id);
    return data;
  };

  const logout = async () => {
    try {
      await logoutApi();
    } finally {
      clearLocalSession();
      broadcastSessionEvent('LOGOUT');
    }
  };

  const applyOrganizationSetup = (data) => {
    setOrganization(data.organization);
    setMembership(data.membership);
    broadcastSessionEvent('SESSION_UPDATED', currentUserIdRef.current);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        membership,
        role: membership?.role || null,
        capabilities: membership?.capabilities || [],
        unreadCount,
        setUnreadCount,
        refreshUnreadCount,
        loading,
        isAuthenticated: Boolean(user),
        login,
        register,
        logout,
        refreshSession,
        applyOrganizationSetup
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
