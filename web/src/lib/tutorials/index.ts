/**
 * Tutorial registry — the single source of help content for the Help centre,
 * guided tours, the global search and the AI assistant's guide tool (server).
 * Plain TypeScript only: no React / browser imports.
 */
import type { Tutorial, TutorialCategory, TutorialStep } from './types';
import { GETTING_STARTED, AI_TUTORIALS } from './content/core';
import { CRM_TUTORIALS } from './content/crm';
import { FINANCE_TUTORIALS } from './content/finance';
import { RECRUITMENT_TUTORIALS } from './content/recruitment';
import { HR_TUTORIALS } from './content/hr';
import { EMAIL_TUTORIALS, WEBSITE_TUTORIALS } from './content/marketing';
import { ANALYTICS_TUTORIALS } from './content/analytics';
import { TEAM_TUTORIALS, SETTINGS_TUTORIALS } from './content/admin';

export type { Tutorial, TutorialCategory, TutorialStep };

export const TUTORIALS: Tutorial[] = [
  ...GETTING_STARTED,
  ...AI_TUTORIALS,
  ...CRM_TUTORIALS,
  ...FINANCE_TUTORIALS,
  ...RECRUITMENT_TUTORIALS,
  ...HR_TUTORIALS,
  ...EMAIL_TUTORIALS,
  ...WEBSITE_TUTORIALS,
  ...ANALYTICS_TUTORIALS,
  ...TEAM_TUTORIALS,
  ...SETTINGS_TUTORIALS,
];

/** Display order of categories. */
export const TUTORIAL_CATEGORIES: TutorialCategory[] = [
  'Getting started', 'AI', 'CRM', 'Finance', 'Recruitment', 'HR', 'Emails', 'Website', 'Team', 'Settings',
];

/** The first-run tour. */
export const WELCOME_TOUR_ID = 'welcome-tour';

/** Shown first when there is no query (and in "Popular"). */
export const POPULAR_TUTORIAL_IDS = [
  'welcome-tour', 'invoice-create', 'crm-deals-pipeline', 'candidate-add', 'employee-add',
  'attendance-daily-register', 'invoice-record-payment', 'leave-requests', 'payroll-processing',
  'email-campaign', 'global-search', 'ai-assistant-basics',
];

const BY_ID = new Map(TUTORIALS.map((t) => [t.id, t]));

export function getTutorial(id: string | null | undefined): Tutorial | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export function tutorialsByCategory(list: Tutorial[] = TUTORIALS): { category: TutorialCategory; tutorials: Tutorial[] }[] {
  return TUTORIAL_CATEGORIES
    .map((category) => ({ category, tutorials: list.filter((t) => t.category === category) }))
    .filter((g) => g.tutorials.length > 0);
}

// ─── Search ──────────────────────────────────────────────────────────────

const STOP = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'how', 'do', 'i', 'can', 'my', 'me', 'is', 'it',
  'with', 'what', 'where', 'from', 'by', 'at', 'be', 'we', 'you', 'your', 'our', 'this', 'that', 'want', 'need',
  'please', 'help', 'show', 'about', 'into', 'up', 'way', 'should', 'does',
]);

/** Everyday words → vocabulary used in the tutorials. */
const SYNONYMS: Record<string, string[]> = {
  bill: ['invoice'], billing: ['invoice'], quote: ['quotation'], estimate: ['quotation'],
  customer: ['client'], company: ['client'], account: ['client', 'account'], lead: ['deal', 'enquiry'],
  opportunity: ['deal'], sale: ['deal'], pipeline: ['deal', 'pipeline'],
  staff: ['employee'], worker: ['employee'], hire: ['employee', 'onboard'], onboarding: ['onboard'],
  salary: ['payroll'], wage: ['payroll'], payslip: ['payroll'], pay: ['payroll', 'payment'],
  vacation: ['leave'], holiday: ['leave', 'holiday'], absence: ['leave', 'attendance'], sick: ['leave'],
  cv: ['candidate', 'cv'], resume: ['cv', 'candidate'], applicant: ['candidate'], vacancy: ['job'], position: ['job'],
  meeting: ['interview', 'task'], followup: ['task'], reminder: ['task', 'reminder'], todo: ['task'],
  newsletter: ['campaign'], mail: ['email'], smtp: ['smtp', 'email'], unsubscribe: ['unsubscribe', 'suppression'],
  website: ['website', 'page'], homepage: ['homepage', 'website'], site: ['website'],
  permission: ['role', 'permission'], access: ['role', 'permission', 'portal'], password: ['password', 'user'],
  visa: ['compliance', 'document'], passport: ['compliance', 'document'], emirates: ['compliance', 'document'],
  expiry: ['compliance', 'renewal'], renew: ['renewal', 'compliance'], gratuity: ['gratuity', 'offboard'],
  resign: ['offboard'], termination: ['offboard'], exit: ['offboard'], overtime: ['attendance', 'timesheet'],
  receivable: ['receivable', 'aging'], debtor: ['receivable', 'aging'], overdue: ['aging', 'overdue'],
  tax: ['vat'], refund: ['credit'], ai: ['ai', 'assistant'], chatbot: ['assistant'], gpt: ['assistant', 'ai'],
  report: ['report'], dashboard: ['dashboard'], laptop: ['asset'], phone: ['asset'], outsourcing: ['assignment'],
  deployment: ['assignment'], placement: ['assignment', 'share'],
};

function stem(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[*_`]/g, ' ').split(/[^a-z0-9&]+/).filter(Boolean).map(stem);
}

type Indexed = { t: Tutorial; title: Set<string>; titleText: string; kw: Set<string>; summary: Set<string>; steps: Set<string>; body: Set<string>; cat: Set<string>; route: string };

let INDEX: Indexed[] | null = null;
function index(): Indexed[] {
  if (INDEX) return INDEX;
  INDEX = TUTORIALS.map((t) => ({
    t,
    title: new Set(tokenize(t.title)),
    titleText: t.title.toLowerCase(),
    kw: new Set(t.keywords.flatMap(tokenize)),
    summary: new Set(tokenize(t.summary)),
    steps: new Set(t.steps.flatMap((s) => tokenize(s.title))),
    body: new Set(t.steps.flatMap((s) => tokenize(`${s.body} ${s.tip ?? ''}`))),
    cat: new Set(tokenize(t.category)),
    route: t.route.toLowerCase(),
  }));
  return INDEX;
}

function hasPrefix(set: Set<string>, tok: string): boolean {
  if (tok.length < 3) return false;
  for (const w of set) if (w.startsWith(tok)) return true;
  return false;
}

/** Score one query token (and its synonyms) against a tutorial. */
function tokenScore(ix: Indexed, tok: string): number {
  const variants = [tok, ...(SYNONYMS[tok] ?? []).map(stem)];
  let best = 0;
  variants.forEach((v, i) => {
    const w = i === 0 ? 1 : 0.7; // synonyms count a bit less
    let s = 0;
    if (ix.title.has(v)) s = Math.max(s, 10);
    if (ix.kw.has(v)) s = Math.max(s, 8);
    if (ix.cat.has(v)) s = Math.max(s, 5);
    if (ix.summary.has(v)) s = Math.max(s, 5);
    if (ix.steps.has(v)) s = Math.max(s, 4);
    if (ix.body.has(v)) s = Math.max(s, 1.5);
    if (!s && i === 0) {
      // type-ahead: "invo" → invoice
      if (hasPrefix(ix.title, v)) s = 7;
      else if (hasPrefix(ix.kw, v)) s = 5;
      else if (hasPrefix(ix.summary, v) || hasPrefix(ix.steps, v)) s = 3;
      else if (ix.route.includes(v) && v.length >= 3) s = 2;
    }
    best = Math.max(best, s * w);
  });
  return best;
}

/**
 * Rank tutorials for a free-text query. Empty query → popular tutorials first.
 * Scoring: per-token weights (title > keywords > summary/category > step titles > body),
 * synonyms, prefix matching, a coverage factor (share of query words matched) and a
 * phrase bonus when the query appears verbatim in the title.
 */
export function searchTutorials(query: string, limit = 10): Tutorial[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) {
    const pop = POPULAR_TUTORIAL_IDS.map((id) => BY_ID.get(id)).filter(Boolean) as Tutorial[];
    const rest = TUTORIALS.filter((t) => !POPULAR_TUTORIAL_IDS.includes(t.id));
    return [...pop, ...rest].slice(0, limit);
  }
  const raw = tokenize(q);
  const toks = raw.filter((w) => !STOP.has(w));
  const terms = toks.length ? toks : raw;
  if (!terms.length) return [];
  const scored: { t: Tutorial; s: number }[] = [];
  for (const ix of index()) {
    let sum = 0;
    let hit = 0;
    for (const tok of terms) {
      const s = tokenScore(ix, tok);
      if (s > 0) { hit++; sum += s; }
    }
    if (!hit) continue;
    const coverage = hit / terms.length;
    let score = sum * (0.35 + 0.65 * coverage * coverage);
    if (ix.titleText.includes(q)) score += 15;
    if (ix.t.id === q) score += 50;
    scored.push({ t: ix.t, s: score });
  }
  scored.sort((a, b) => b.s - a.s || a.t.title.localeCompare(b.t.title));
  // Drop weak tail matches when there are strong ones.
  const top = scored[0]?.s ?? 0;
  return scored.filter((x) => x.s >= top * 0.18).slice(0, limit).map((x) => x.t);
}

// ─── Page matching ───────────────────────────────────────────────────────

const clean = (p: string) => (p.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/';

function pathMatches(pattern: string, pathname: string): 0 | 1 | 2 {
  const pat = clean(pattern);
  if (pat.endsWith('/*')) {
    const base = pat.slice(0, -2);
    return pathname.startsWith(base + '/') ? 1 : 0;
  }
  return pat === pathname ? 2 : 0;
}

/** Tutorials relevant to the page at `pathname`, most relevant first. */
export function tutorialsForPath(pathname: string): Tutorial[] {
  const p = clean(pathname || '/');
  const scored: { t: Tutorial; s: number }[] = [];
  TUTORIALS.forEach((t, i) => {
    let s = 0;
    if (clean(t.route) === p) s = 100;
    else if (t.steps.some((st) => st.route && clean(st.route) === p)) s = 60;
    else if ((t.pages ?? []).some((pg) => pathMatches(pg, p) > 0)) s = 50;
    if (s) scored.push({ t, s: s - i * 0.01 });
  });
  return scored.sort((a, b) => b.s - a.s).map((x) => x.t);
}
