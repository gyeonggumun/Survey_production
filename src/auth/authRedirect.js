export function getSafeReturnPath(location) {
  const { pathname, search } = location.state?.from ?? {};
  return typeof pathname === 'string' && pathname.startsWith('/') && pathname !== '/auth'
    ? { pathname, search: typeof search === 'string' && search.startsWith('?') ? search : '' }
    : '/';
}
