import { createContext, useContext, useMemo, useState, useCallback, useEffect } from 'react';
import api from '../config/api';

const AuthContext = createContext(null);
const OFFLINE_CREDS_KEY = 'pos_last_credentials';

function toBase64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function fromBase64(str) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function derivePasswordHash(password, saltBytes) {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return null;
  }
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return toBase64(bits);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('pos_user');
    return raw ? JSON.parse(raw) : null;
  });

  useEffect(() => {
    const token = localStorage.getItem('pos_token');
    if (!token || !navigator.onLine) return;
    api.get('/auth/me')
      .then(({ data }) => {
        if (data && data.id) {
          localStorage.setItem('pos_user', JSON.stringify(data));
          setUser(data);
        }
      })
      .catch(() => {});
  }, []);

  const login = async (username, password) => {
    try {
      const { data } = await api.post('/auth/login', { username, password });
      localStorage.setItem('pos_token', data.token);
      localStorage.setItem('pos_user', JSON.stringify(data.user));

      if (typeof window !== 'undefined' && window.crypto?.subtle && window.crypto?.getRandomValues) {
        const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
        const hash = await derivePasswordHash(password, saltBytes);
        if (hash) {
          localStorage.setItem(OFFLINE_CREDS_KEY, JSON.stringify({
            username: username.toLowerCase().trim(),
            salt: toBase64(saltBytes),
            hash,
            user: data.user,
            token: data.token,
          }));
        } else {
          localStorage.removeItem(OFFLINE_CREDS_KEY);
        }
      } else {
        localStorage.removeItem(OFFLINE_CREDS_KEY);
      }

      setUser(data.user);
      return data.user;
    } catch (err) {
      // Never fall back to offline login when the server responded (e.g. 401 wrong password, 422, 403)
      if (err.response) {
        throw err;
      }
      // Allow offline login only when genuinely offline and WebCrypto verification is available
      if (navigator.onLine) {
        throw err;
      }
      const offlineCreds = localStorage.getItem(OFFLINE_CREDS_KEY);
      if (!offlineCreds || !window.crypto?.subtle) {
        throw err;
      }
      let parsed = null;
      try {
        parsed = JSON.parse(offlineCreds);
      } catch {
        throw err;
      }
      if (
        !parsed ||
        parsed.username !== username.toLowerCase().trim() ||
        !parsed.salt ||
        !parsed.hash
      ) {
        throw err;
      }
      const computedHash = await derivePasswordHash(password, fromBase64(parsed.salt));
      if (!computedHash || !constantTimeEqual(computedHash, parsed.hash)) {
        throw new Error('Invalid offline credentials');
      }
      localStorage.setItem('pos_token', parsed.token || 'offline_token');
      localStorage.setItem('pos_user', JSON.stringify(parsed.user));
      setUser(parsed.user);
      return parsed.user;
    }
  };

  const logout = () => {
    localStorage.removeItem('pos_token');
    localStorage.removeItem('pos_user');
    setUser(null);
  };

  const can = useCallback((code) => !!user?.permissions?.includes(code), [user]);

  const value = useMemo(
    () => ({ user, login, logout, isAuthenticated: !!user, can }),
    [user, can]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
