import { useSyncExternalStore } from 'react';

const subscribe = (onChange) => {
  addEventListener('hashchange', onChange);
  return () => removeEventListener('hashchange', onChange);
};

/** Addresses look like #ebike, #ebike-battery, #login, #signup, or #import */
export function useHashRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const raw = hash.slice(1);
  if (raw === 'login' || raw === 'signup' || raw === 'import') {
    return { page: raw, productId: '', partId: null };
  }
  const [productId = '', partId = null] = raw.split('-');
  return { page: productId ? 'viewer' : 'home', productId, partId };
}

export const go = (to) => {
  location.hash = to;
};
