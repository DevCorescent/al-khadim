/**
 * Sanity check for the tutorial registry.
 *   npx tsx scripts/check-tutorials.ts
 * - every tutorial id is unique
 * - every tutorial / step route exists as a page under src/app/admin
 * - every `related` id resolves
 * - every [data-tour="…"] used in a target exists somewhere in src (git grep)
 */
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { TUTORIALS, getTutorial, searchTutorials, tutorialsForPath } from '../src/lib/tutorials';

const root = path.resolve(__dirname, '..');
const errors: string[] = [];
const warn: string[] = [];

const pageExists = (route: string) => {
  const p = route.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!p.startsWith('/admin')) return false;
  return existsSync(path.join(root, 'src/app', p, 'page.tsx'));
};

const ids = new Set<string>();
for (const t of TUTORIALS) {
  if (ids.has(t.id)) errors.push(`duplicate id ${t.id}`);
  ids.add(t.id);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t.id)) errors.push(`id not kebab-case: ${t.id}`);
  if (!pageExists(t.route)) errors.push(`${t.id}: route ${t.route} has no page`);
  if (t.steps.length < 2 || t.steps.length > 8) warn.push(`${t.id}: ${t.steps.length} steps`);
  t.steps.forEach((s, i) => { if (s.route && !pageExists(s.route)) errors.push(`${t.id} step ${i + 1}: route ${s.route} has no page`); });
}
for (const t of TUTORIALS) for (const r of t.related ?? []) if (!getTutorial(r)) errors.push(`${t.id}: related "${r}" not found`);

// data-tour targets
const tourIds = new Set<string>();
for (const t of TUTORIALS) for (const s of t.steps) for (const m of (s.target ?? '').matchAll(/data-tour="([^"]+)"/g)) tourIds.add(m[1]);
let defined = '';
try { defined = execSync(`git grep -h -o --untracked -E '(data-tour=("[^"]+"|\\{[^}]+\\})|tour="[^"]+")' -- src`, { cwd: root, maxBuffer: 1 << 26 }).toString(); } catch { /* none */ }
const definedSet = new Set([...defined.matchAll(/data-tour="([^"]+)"/g)].map((m) => m[1]));
// Dynamic values: data-tour={`prefix-${x}`} and <Tabs tour="prefix"> (tabs get `${tour}-${key}`).
const prefixes = [
  ...[...defined.matchAll(/data-tour=\{`([a-z0-9-]+)-\$\{/g)].map((m) => m[1] + '-'),
  ...[...defined.matchAll(/(?:^|[^-])tour="([^"]+)"/gm)].map((m) => m[1] + '-'),
];
for (const id of tourIds) {
  if (definedSet.has(id) || prefixes.some((p) => id.startsWith(p))) continue;
  errors.push(`data-tour="${id}" is targeted but not defined in src`);
}

// smoke-test search
const q = (s: string) => searchTutorials(s, 3).map((t) => t.id).join(', ');
console.log(`Tutorials: ${TUTORIALS.length}`);
const byCat: Record<string, number> = {};
for (const t of TUTORIALS) byCat[t.category] = (byCat[t.category] ?? 0) + 1;
console.log('By category:', byCat);
for (const s of ['record payment', 'create invoice', 'approve leave', 'add employee', 'gratuity', 'visa expiry', 'drag deals', 'smtp gmail', 'cv upload', 'invo']) console.log(`  search "${s}" → ${q(s)}`);
console.log('  for /admin/crm/invoices/abc →', tutorialsForPath('/admin/crm/invoices/abc').slice(0, 4).map((t) => t.id).join(', '));
if (warn.length) console.log('Warnings:\n  ' + warn.join('\n  '));
if (errors.length) { console.error('ERRORS:\n  ' + errors.join('\n  ')); process.exit(1); }
console.log('OK — ids unique, routes exist, related resolve, targets defined.');
