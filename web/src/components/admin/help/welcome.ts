'use client';
/** First-run welcome tour. Call from the admin layout once the user is known. */
import { useAssistantBus } from '@/lib/assistantBus';
import { getTutorial, WELCOME_TOUR_ID } from '@/lib/tutorials';

const key = (userId: string) => `akh-welcome-tour:${userId}`;

/**
 * Starts the welcome tour the first time `userId` signs in on this device.
 * Returns true when the tour was started. Does nothing if a tour is already running.
 * Pass `{ force: true }` to start it regardless of the flag.
 */
export function maybeStartWelcomeTour(userId: string | null | undefined, opts: { force?: boolean; delayMs?: number } = {}): boolean {
  if (typeof window === 'undefined' || !userId || !getTutorial(WELCOME_TOUR_ID)) return false;
  try {
    if (!opts.force && localStorage.getItem(key(userId))) return false;
    localStorage.setItem(key(userId), new Date().toISOString());
  } catch { if (!opts.force) return false; }
  const start = () => {
    const bus = useAssistantBus.getState();
    if (!bus.activeTour) bus.startTour(WELCOME_TOUR_ID, 0);
  };
  if (opts.delayMs) setTimeout(start, opts.delayMs); else start();
  return true;
}

/** Clears the flag so the welcome tour runs again on next call. */
export function resetWelcomeTour(userId: string) {
  try { localStorage.removeItem(key(userId)); } catch { /* ignore */ }
}
