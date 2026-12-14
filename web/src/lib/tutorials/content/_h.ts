/** Small helpers for writing tutorial content. */
import type { TutorialStep } from '../types';

/** `[data-tour="id"]` selector. Several ids → selector list (first visible match wins). */
export const T = (...ids: string[]) => ids.map((id) => `[data-tour="${id}"]`).join(', ');

/** Step shorthand. */
export const step = (
  title: string,
  body: string,
  opts: Omit<TutorialStep, 'title' | 'body'> = {},
): TutorialStep => ({ title, body, ...opts });
