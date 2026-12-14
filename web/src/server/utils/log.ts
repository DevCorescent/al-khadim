/**
 * Diagnostic logging that is silent in production (keeps PII such as parsed CV names,
 * emails and phone numbers out of production logs). Use console.warn/console.error for
 * problems that must always be visible.
 */
export const debugLog: (...args: unknown[]) => void =
  process.env.NODE_ENV === 'production' ? () => {} : (...args) => console.log(...args);
