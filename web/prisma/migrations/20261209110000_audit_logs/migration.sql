-- System-wide audit logging (src/server/audit). Extends the existing audit_logs table
-- in place: every existing row is kept and backfilled.

-- userId becomes optional (portal users, anonymous and system actors have no staff user)
-- and audit rows now survive the deletion of the user (actor name/email are snapshotted).
ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_userId_fkey";
ALTER TABLE "audit_logs" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- New columns (all nullable or defaulted, so existing rows stay valid).
ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "actorType"  TEXT NOT NULL DEFAULT 'staff',
  ADD COLUMN IF NOT EXISTS "actorId"    TEXT,
  ADD COLUMN IF NOT EXISTS "actorName"  TEXT,
  ADD COLUMN IF NOT EXISTS "actorEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "entity"     TEXT,
  ADD COLUMN IF NOT EXISTS "entityId"   TEXT,
  ADD COLUMN IF NOT EXISTS "summary"    TEXT,
  ADD COLUMN IF NOT EXISTS "changes"    JSONB,
  ADD COLUMN IF NOT EXISTS "method"     TEXT,
  ADD COLUMN IF NOT EXISTS "path"       TEXT,
  ADD COLUMN IF NOT EXISTS "statusCode" INTEGER,
  ADD COLUMN IF NOT EXISTS "durationMs" INTEGER,
  ADD COLUMN IF NOT EXISTS "success"    BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "severity"   TEXT NOT NULL DEFAULT 'info',
  ADD COLUMN IF NOT EXISTS "source"     TEXT,
  ADD COLUMN IF NOT EXISTS "requestId"  TEXT;

-- Backfill existing rows (login entries and the few module-specific entries).
UPDATE "audit_logs" a
SET "actorId"    = a."userId",
    "actorName"  = u."name",
    "actorEmail" = u."email"
FROM "users" u
WHERE a."userId" = u."id" AND a."actorId" IS NULL;

UPDATE "audit_logs"
SET "module"  = lower("module"),
    "summary" = CASE WHEN "action" = 'LOGIN' THEN 'Signed in to the admin panel'
                     ELSE initcap(replace(lower("action"), '_', ' ')) || ' (' || lower("module") || ')' END,
    "entityId" = COALESCE("entityId", "recordId"),
    "source"   = COALESCE("source", 'http')
WHERE "summary" IS NULL;

-- Indexes for the Super Admin audit log page (filters + per-record history).
CREATE INDEX IF NOT EXISTS "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_module_createdAt_idx" ON "audit_logs"("module", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_action_createdAt_idx" ON "audit_logs"("action", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_entity_entityId_idx" ON "audit_logs"("entity", "entityId");
CREATE INDEX IF NOT EXISTS "audit_logs_actorType_createdAt_idx" ON "audit_logs"("actorType", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_severity_createdAt_idx" ON "audit_logs"("severity", "createdAt");
