const LAST_ADMIN_ROUTE_KEY = 'sheetconnect:last-admin-route';
const ADMIN_ROUTE_RESTORED_KEY = 'sheetconnect:admin-route-restored';

const RESTORABLE_ADMIN_PREFIXES = ['/dashboard', '/users', '/workflows'];

function canUseBrowserStorage() {
  return typeof window !== 'undefined';
}

export function isRestorableAdminRoute(path: string) {
  if (!path || path === '/login') {
    return false;
  }

  return RESTORABLE_ADMIN_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
}

export function buildCurrentAdminRoute() {
  if (!canUseBrowserStorage()) {
    return null;
  }

  const { pathname, search, hash } = window.location;
  return `${pathname}${search}${hash}`;
}

export function saveLastAdminRoute(path: string) {
  if (!canUseBrowserStorage() || !isRestorableAdminRoute(path)) {
    return;
  }

  window.localStorage.setItem(LAST_ADMIN_ROUTE_KEY, path);
}

export function getLastAdminRoute() {
  if (!canUseBrowserStorage()) {
    return null;
  }

  const path = window.localStorage.getItem(LAST_ADMIN_ROUTE_KEY);
  return path && isRestorableAdminRoute(path) ? path : null;
}

export function markAdminRouteRestored() {
  if (!canUseBrowserStorage()) {
    return;
  }

  window.sessionStorage.setItem(ADMIN_ROUTE_RESTORED_KEY, '1');
}

export function hasRestoredAdminRouteThisSession() {
  if (!canUseBrowserStorage()) {
    return true;
  }

  return window.sessionStorage.getItem(ADMIN_ROUTE_RESTORED_KEY) === '1';
}

export function clearAdminRouteRestoreState() {
  if (!canUseBrowserStorage()) {
    return;
  }

  window.sessionStorage.removeItem(ADMIN_ROUTE_RESTORED_KEY);
}
