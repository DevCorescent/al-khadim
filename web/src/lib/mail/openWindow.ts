/** Opens (or focuses) the standalone mail window. Falls back to a normal tab if popups are blocked. */
export function openMailWindow(query = '') {
  const url = `/mail${query}`;
  const w = window.open(url, 'ak-mail');
  if (w) { try { w.focus(); } catch { /* cross-window focus can be refused */ } }
  else window.location.href = url;
}
