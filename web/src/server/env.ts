/**
 * Startup validation of the server's environment variables (called from
 * src/instrumentation.ts). Missing or unsafe required values stop the server with one
 * clear message listing every problem, instead of failing later on the first request
 * that happens to need them (e.g. "secretOrPrivateKey must have a value" at login).
 * Optional-but-recommended settings only produce warnings.
 */
const PLACEHOLDERS = ['change-me', 'changeme', 'secret', 'your-secret', 'placeholder'];

export function validateEnv(env: NodeJS.ProcessEnv = process.env) {
  const prod = env.NODE_ENV === 'production';
  const errors: string[] = [];
  const warnings: string[] = [];

  const db = env.DATABASE_URL;
  if (!db) errors.push('DATABASE_URL is not set (postgresql://user:password@host:5432/db).');
  else if (!/^postgres(ql)?:\/\//.test(db)) errors.push('DATABASE_URL must be a postgresql:// connection string.');

  for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const) {
    const v = env[key];
    if (!v) errors.push(`${key} is not set (use a long random string, e.g. \`openssl rand -hex 32\`).`);
    else if (prod && (v.length < 32 || PLACEHOLDERS.some(p => v.toLowerCase().startsWith(p)))) {
      errors.push(`${key} is too short or a placeholder — use at least 32 random characters in production.`);
    }
  }
  if (env.JWT_SECRET && env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
    (prod ? errors : warnings).push('JWT_SECRET and JWT_REFRESH_SECRET must be different values.');
  }

  if (prod) {
    if (!env.WEB_URL) warnings.push('WEB_URL is not set — links in emails will point to http://localhost:3000.');
    else if (/localhost|127\.0\.0\.1/.test(env.WEB_URL)) warnings.push(`WEB_URL is ${env.WEB_URL} — links in emails will not work for recipients.`);
    if (/^(1|true|yes)$/i.test(env.MAIL_DRY_RUN || '')) warnings.push('MAIL_DRY_RUN is on — NO email will be delivered (invites, password resets, campaigns). Remove it for go-live.');
    if (!env.NEXT_PUBLIC_SITE_URL || /localhost|127\.0\.0\.1/.test(env.NEXT_PUBLIC_SITE_URL)) warnings.push('NEXT_PUBLIC_SITE_URL is not set to the public domain — canonical links, sitemap and social cards will be wrong. It is baked in at build time.');
    if (!env.CREDENTIALS_SECRET) warnings.push('CREDENTIALS_SECRET is not set — stored SMTP/AI credentials are encrypted with JWT_SECRET, so rotating JWT_SECRET would make them unreadable.');
    if (env.NEXT_PUBLIC_API_URL && /localhost|127\.0\.0\.1/.test(env.NEXT_PUBLIC_API_URL)) {
      warnings.push('NEXT_PUBLIC_API_URL points at localhost — leave it empty to use the same origin.');
    }
    const r2 = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'].filter(k => env[k]);
    if (r2.length && r2.length < 4) warnings.push('R2 storage is partly configured — set all of R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (files fall back to local uploads/ until then).');
  }

  for (const w of warnings) console.warn(`[env] ${w}`);
  if (errors.length) {
    const msg = `Invalid server environment:\n  - ${errors.join('\n  - ')}\nSee web/.env.example.`;
    console.error(`[env] ${msg}`);
    throw new Error(msg);
  }
}
