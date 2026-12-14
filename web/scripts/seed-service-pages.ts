/**
 * Creates and publishes the service pages and the /services overview, then
 * points the homepage and footer service links at them.
 *
 *   npx tsx scripts/seed-service-pages.ts            # create what's missing
 *   npx tsx scripts/seed-service-pages.ts --force    # also rebuild existing service pages
 *
 * Existing pages are left alone unless --force is given, so edits made in the
 * builder are never overwritten by accident.
 */
import 'dotenv/config';
import { randomBytes } from 'crypto';
import { writeFileSync } from 'fs';
import { Client } from 'pg';
import { buildServiceDoc, buildServicesIndexDoc } from '../src/lib/pageBuilder/serviceTemplate';
import { SERVICES } from './service-catalog';

const force = process.argv.includes('--force');
const id = () => `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`.slice(0, 25);

async function upsertPage(db: Client, slug: string, title: string, doc: unknown) {
  const { rows } = await db.query('select id from pages where slug = $1', [slug]);
  const json = JSON.stringify(doc);
  if (rows.length && !force) return 'kept';
  if (rows.length) {
    await db.query(`update pages set title=$2, status='published', draft=$3::jsonb, published=$3::jsonb, published_at=now(), updated_at=now() where id=$1`, [rows[0].id, title, json]);
    await db.query(`insert into page_revisions (id, page_id, title, label, content, created_at) values ($1,$2,$3,'Rebuilt from template',$4::jsonb,now())`, [id(), rows[0].id, title, json]);
    return 'rebuilt';
  }
  const pageId = id();
  await db.query(`insert into pages (id, title, slug, status, draft, published, published_at, created_at, updated_at) values ($1,$2,$3,'published',$4::jsonb,$4::jsonb,now(),now(),now())`, [pageId, title, slug, json]);
  await db.query(`insert into page_revisions (id, page_id, title, label, content, created_at) values ($1,$2,$3,'Published',$4::jsonb,now())`, [id(), pageId, title, json]);
  return 'created';
}

const LINKS: [RegExp, string][] = [
  [/^placement/i, 'placement'], [/^recruitment/i, 'recruitment'], [/outsourcing/i, 'outsourcing'],
  [/^management consultancy|^consultancy$/i, 'management-consultancy'], [/^hr consultancy/i, 'hr-consultancy'],
  [/manpower/i, 'manpower-supply'], [/pro services|visa/i, 'visa-pro-services'], [/executive search/i, 'executive-search'],
  [/talent assessment/i, 'talent-assessment'], [/payroll/i, 'payroll-compliance'], [/transport/i, 'employee-transport'],
  [/accommodation/i, 'accommodation'], [/insurance/i, 'insurance'], [/ticketing/i, 'air-ticketing'],
];
const hrefFor = (label: string) => { const hit = LINKS.find(([re]) => re.test(label.trim())); return hit ? `/services/${hit[1]}` : null; };

async function main() {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const names = SERVICES.map(s => s.short);
    for (const s of SERVICES) console.log(`${await upsertPage(db, s.slug, s.title, buildServiceDoc(s, names))}  /services/${s.slug}`);
    // The overview keeps its own slug; /services finds it by its page type.
    console.log(`${await upsertPage(db, 'services-overview', 'Services Overview', buildServicesIndexDoc())}  /services (overview)`);

    // Homepage + footer service links → the new pages.
    const { rows } = await db.query("select key, value from site_config where key in ('homepage','footer')");
    writeFileSync(`site-config-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(rows, null, 2));
    for (const r of rows) {
      let changed = 0;
      if (r.key === 'homepage') {
        for (const sec of r.value.sections || []) {
          if (!['services', 'serviceStrip'].includes(sec.type)) continue;
          for (const it of sec.items || []) {
            const to = hrefFor(String(it.title || it.label || ''));
            if (to && it.href !== to) { it.href = to; changed++; }
          }
        }
      } else {
        for (const col of r.value.columns || []) for (const l of col.links || []) {
          if (!String(l.href || '').startsWith('/services')) continue;
          const to = hrefFor(String(l.label || ''));
          if (to && l.href !== to) { l.href = to; changed++; }
        }
      }
      if (changed) await db.query('update site_config set value = $2::jsonb where key = $1', [r.key, JSON.stringify(r.value)]);
      console.log(`${r.key}: ${changed} link(s) updated`);
    }
  } finally {
    await db.end();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
