/**
 * Step-by-step guidance tools backed by the tutorial library (src/lib/tutorials).
 * Tutorials are filtered by the user's permissions exactly like the admin UI does
 * (canViewPath on the tutorial's starting route, using the server-computed
 * effective permissions), so a role never learns about screens it can't open.
 *
 * getTutorial returns a structured `guide` block; the chat UI renders it as a
 * numbered checklist with "Show me on the page" (guided tour) and "Go to page".
 */
import { TUTORIALS, getTutorial as findTutorial, searchTutorials, tutorialsForPath } from '@/lib/tutorials';
import type { Tutorial } from '@/lib/tutorials/types';
import { canViewPath } from '@/lib/permissions';
import { MODULES } from '@/lib/permissionMatrix';
import type { AiTool, AiToolContext } from './_registry';

const ANY_STAFF = Object.keys(MODULES).map((module) => ({ module, action: MODULES[module][0] }));

export function tutorialVisible(t: Tutorial, ctx: Pick<AiToolContext, 'user' | 'perms'>) {
  return canViewPath({ role: ctx.user.role, permissions: ctx.perms }, t.route);
}

/** The structured guide block the UI renders (plain data — no HTML). */
export function guideBlock(t: Tutorial) {
  return {
    tutorialId: t.id,
    title: t.title,
    summary: t.summary,
    category: t.category,
    route: t.route,
    minutes: t.minutes,
    steps: t.steps.map((s) => ({ title: s.title, body: s.body, route: s.route || null, tip: s.tip || null, hasTarget: !!s.target })),
  };
}

const tools: AiTool[] = [
  {
    name: 'findTutorials',
    description: 'Search the in-app how-to guides (step-by-step tutorials for workflows like creating an invoice, adding a candidate, approving leave, setting up an email automation…). Use for any "how do I…" question, then call getTutorial on the best match.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What the user wants to do, e.g. "send an invoice"' },
        forCurrentPage: { type: 'boolean', description: 'List the guides for the page the user is on (for "what can I do here?")' },
      },
      additionalProperties: false,
    },
    permission: ANY_STAFF,
    group: 'learn',
    handler: async (args, ctx) => {
      const q = String(args.query || '').slice(0, 120);
      const onPage = args.forCurrentPage && typeof ctx.pathname === 'string' && ctx.pathname ? tutorialsForPath(ctx.pathname) : null;
      const found = (onPage && onPage.length ? onPage : q ? searchTutorials(q) : TUTORIALS).filter((t) => tutorialVisible(t, ctx)).slice(0, 8);
      if (!found.length) return { summary: `No guide matches "${q || 'this page'}" among the pages you can access.` };
      return {
        summary: `${found.length} guide${found.length === 1 ? '' : 's'} match "${q || 'this page'}". Best match: "${found[0].title}" (id ${found[0].id}).`,
        table: {
          columns: [{ key: 'title', label: 'Guide' }, { key: 'category', label: 'Area' }, { key: 'minutes', label: 'Minutes' }, { key: 'id', label: 'ID' }],
          rows: found.map((t) => ({ title: t.title, category: t.category, minutes: t.minutes, id: t.id })),
        },
      };
    },
  },
  {
    name: 'getTutorial',
    description: 'Get the full step-by-step guide for one tutorial id (from findTutorials). The user sees it as an interactive checklist with "Show me on the page" and "Go to page" buttons — explain the steps in your own words, do not paste them all back verbatim.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Tutorial id' } },
      required: ['id'],
      additionalProperties: false,
    },
    permission: ANY_STAFF,
    group: 'learn',
    handler: async (args, ctx) => {
      const t = findTutorial(String(args.id || ''));
      if (!t || !tutorialVisible(t, ctx)) return { summary: `No guide with id "${args.id}" is available to you. Use findTutorials to search.` };
      return {
        summary: `Guide "${t.title}" — ${t.steps.length} steps, about ${t.minutes} min, starts on ${t.route}.`,
        guide: guideBlock(t),
      };
    },
  },
];

export default tools;
