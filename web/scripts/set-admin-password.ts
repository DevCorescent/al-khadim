/**
 * Sets a new password for a staff account from the server shell. Use it at go-live to
 * replace the seeded default password, or to recover a locked-out super admin.
 *
 *   npm run admin:set-password -- --email admin@alkhadim.ae
 *
 * The password is read from the ADMIN_NEW_PASSWORD environment variable if set,
 * otherwise it is asked for on the terminal (input hidden). It is never printed.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import readline from 'node:readline';
import { prisma } from '@/lib/prisma';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let prompted = false;
    out._writeToOutput = (s: string) => {
      if (!prompted) { out.output.write(s); prompted = true; } else out.output.write('*'.repeat(s.length ? 1 : 0));
    };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

function weakness(pw: string): string | null {
  if (pw.length < 12) return 'must be at least 12 characters';
  if (pw === 'Admin@123' || /^demo@/i.test(pw)) return 'is a known default password';
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) return 'must mix upper-case, lower-case letters and digits';
  return null;
}

async function main() {
  const email = (arg('email') || '').trim().toLowerCase();
  if (!email) {
    console.error('Usage: npm run admin:set-password -- --email <staff email>');
    process.exit(1);
  }
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No staff account with email ${email}.`);
    process.exit(1);
  }

  let pw = process.env.ADMIN_NEW_PASSWORD || '';
  if (!pw) {
    pw = await askHidden('New password: ');
    const again = await askHidden('Repeat password: ');
    if (pw !== again) { console.error('Passwords do not match.'); process.exit(1); }
  }
  const weak = weakness(pw);
  if (weak) { console.error(`Password ${weak}.`); process.exit(1); }

  const hashed = await bcrypt.hash(pw, 12);
  // Clearing the refresh token ends that account's existing sessions.
  await prisma.user.update({ where: { id: user.id }, data: { password: hashed, refreshToken: null } });
  // Revoke every login session of the account (refresh_tokens — src/server/sessions.ts).
  await prisma.refreshToken.updateMany({
    where: { principalType: 'staff', principalId: user.id, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'password_set' },
  });
  console.log(`Password updated for ${email}. Existing sessions were signed out.`);
}

main()
  .catch((e) => { console.error(e?.message || e); process.exit(1); })
  .finally(() => prisma.$disconnect());
