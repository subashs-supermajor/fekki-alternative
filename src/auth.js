const USERS_KEY = 'product_demos_users';
export const SESSION_KEY = 'product_demos_session';

const readJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

export function getSession() {
  return readJson(SESSION_KEY, null);
}

/** The account made first on this browser. IDs are the time of creation, written in base 36. */
export function firstAccountId() {
  const ids = readJson(USERS_KEY, []).map((u) => u.id);
  return ids.sort((a, b) => parseInt(a, 36) - parseInt(b, 36))[0] || '';
}

export function logoutUser() {
  localStorage.removeItem(SESSION_KEY);
}

/** The signed-in account's password, for its own profile page. */
export function getPassword(id) {
  return readJson(USERS_KEY, []).find((u) => u.id === id)?.password || '';
}

export function changePassword(id, password) {
  if (password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
  const users = readJson(USERS_KEY, []);
  if (!users.some((u) => u.id === id)) return { ok: false, error: 'This account was not found. Log in again.' };
  localStorage.setItem(USERS_KEY, JSON.stringify(users.map((u) => (u.id === id ? { ...u, password } : u))));
  return { ok: true };
}

export function registerUser({ name, email, password }) {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanName) return { ok: false, error: 'Please enter your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const users = readJson(USERS_KEY, []);
  if (users.some((u) => u.email === cleanEmail)) {
    return { ok: false, error: 'An account with this email already exists.' };
  }

  const user = { id: Date.now().toString(36), name: cleanName, email: cleanEmail, password };
  localStorage.setItem(USERS_KEY, JSON.stringify([...users, user]));
  const session = { id: user.id, name: user.name, email: user.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return { ok: true, user: session };
}

export function loginUser({ email, password }) {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { ok: false, error: 'Please enter both email and password.' };
  }

  const users = readJson(USERS_KEY, []);
  const match = users.find((u) => u.email === cleanEmail && u.password === password);
  if (!match) {
    return { ok: false, error: 'Invalid email or password.' };
  }

  const session = { id: match.id, name: match.name, email: match.email };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return { ok: true, user: session };
}
