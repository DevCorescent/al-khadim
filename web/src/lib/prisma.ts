import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { auditQueryHook } from "@/server/audit/prismaAudit";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaAudited?: PrismaClient;
};

/**
 * One PrismaClient (and one pg connection pool) per server process.
 *
 * It is kept on globalThis in every environment: in development so hot reloads don't
 * open a new pool each time, and in production so route bundles that each evaluate this
 * module still share the same pool instead of multiplying Postgres connections.
 *
 * Pool tuning (optional env):
 *   DATABASE_POOL_MAX          max connections per process (default 10)
 *   DATABASE_POOL_IDLE_MS      close idle connections after this long (default 30s)
 *   DATABASE_CONNECT_TIMEOUT_MS fail a connection attempt after this long (default 10s)
 */
function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL!,
      max: Number(process.env.DATABASE_POOL_MAX) || 10,
      idleTimeoutMillis: Number(process.env.DATABASE_POOL_IDLE_MS) || 30_000,
      connectionTimeoutMillis: Number(process.env.DATABASE_CONNECT_TIMEOUT_MS) || 10_000,
    }),
  });
}

/** Plain client (no extensions). The audit extension uses it for its "before" reads. */
export const basePrisma = globalForPrisma.prisma ?? (globalForPrisma.prisma = createClient());

/**
 * App-wide client: the same pool, plus the audit query hook. Writes made inside an audit
 * context (API requests, system jobs) get their field-level before/after recorded for the
 * audit log — see src/server/audit/prismaAudit.ts. Typed as PrismaClient: the extension
 * only adds a query hook, the API is unchanged.
 */
export const prisma: PrismaClient =
  globalForPrisma.prismaAudited ??
  (globalForPrisma.prismaAudited = basePrisma.$extends({
    query: { $allModels: { $allOperations: auditQueryHook(() => basePrisma) } },
  }) as unknown as PrismaClient);
