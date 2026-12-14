-- Professional mailbox (/mail): personal IMAP/SMTP accounts, folders, cached messages,
-- the undo/schedule-send outbox, user labels and compose uploads. See docs/mail/CONTRACT.md.


-- CreateTable
CREATE TABLE "mail_accounts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#C3A16A',
    "provider" TEXT NOT NULL,
    "auth_type" TEXT NOT NULL DEFAULT 'password',
    "imap_host" TEXT NOT NULL,
    "imap_port" INTEGER NOT NULL,
    "imap_secure" BOOLEAN NOT NULL DEFAULT true,
    "smtp_host" TEXT NOT NULL,
    "smtp_port" INTEGER NOT NULL,
    "smtp_secure" TEXT NOT NULL DEFAULT 'ssl',
    "username" TEXT NOT NULL,
    "secret_sealed" TEXT NOT NULL,
    "access_token_sealed" TEXT,
    "access_token_expires_at" TIMESTAMP(3),
    "signature_html" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "sync_state" JSONB,
    "status" TEXT NOT NULL DEFAULT 'active',
    "last_error" TEXT,
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mail_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_folders" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "delimiter" TEXT,
    "special_use" TEXT,
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "total_count" INTEGER NOT NULL DEFAULT 0,
    "uid_validity" BIGINT,
    "uid_next" BIGINT,
    "last_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mail_folders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_messages" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "folder_id" TEXT NOT NULL,
    "uid" BIGINT NOT NULL,
    "message_id" TEXT,
    "thread_id" TEXT NOT NULL,
    "in_reply_to" TEXT,
    "references" TEXT,
    "subject" TEXT NOT NULL DEFAULT '',
    "from_name" TEXT,
    "from_email" TEXT,
    "to" JSONB NOT NULL DEFAULT '[]',
    "cc" JSONB NOT NULL DEFAULT '[]',
    "bcc" JSONB NOT NULL DEFAULT '[]',
    "reply_to" JSONB NOT NULL DEFAULT '[]',
    "date" TIMESTAMP(3) NOT NULL,
    "snippet" TEXT NOT NULL DEFAULT '',
    "size" INTEGER NOT NULL DEFAULT 0,
    "has_attachments" BOOLEAN NOT NULL DEFAULT false,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "body_html" TEXT,
    "body_text" TEXT,
    "body_fetched_at" TIMESTAMP(3),
    "seen" BOOLEAN NOT NULL DEFAULT false,
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "answered" BOOLEAN NOT NULL DEFAULT false,
    "draft" BOOLEAN NOT NULL DEFAULT false,
    "category" TEXT NOT NULL DEFAULT 'primary',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "snoozed_until" TIMESTAMP(3),
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "list_unsubscribe" TEXT,
    "ai_summary" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mail_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_outbox" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "send_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mail_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_labels" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#64748b',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mail_labels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mail_uploads" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storage_path" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mail_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mail_accounts_status_idx" ON "mail_accounts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "mail_accounts_user_id_email_key" ON "mail_accounts"("user_id", "email");

-- CreateIndex
CREATE INDEX "mail_folders_account_id_special_use_idx" ON "mail_folders"("account_id", "special_use");

-- CreateIndex
CREATE UNIQUE INDEX "mail_folders_account_id_path_key" ON "mail_folders"("account_id", "path");

-- CreateIndex
CREATE INDEX "mail_messages_account_id_date_idx" ON "mail_messages"("account_id", "date" DESC);

-- CreateIndex
CREATE INDEX "mail_messages_folder_id_date_idx" ON "mail_messages"("folder_id", "date" DESC);

-- CreateIndex
CREATE INDEX "mail_messages_thread_id_idx" ON "mail_messages"("thread_id");

-- CreateIndex
CREATE INDEX "mail_messages_from_email_idx" ON "mail_messages"("from_email");

-- CreateIndex
CREATE INDEX "mail_messages_message_id_idx" ON "mail_messages"("message_id");

-- CreateIndex
CREATE INDEX "mail_messages_snoozed_until_idx" ON "mail_messages"("snoozed_until");

-- CreateIndex
CREATE UNIQUE INDEX "mail_messages_folder_id_uid_key" ON "mail_messages"("folder_id", "uid");

-- CreateIndex
CREATE INDEX "mail_outbox_status_send_at_idx" ON "mail_outbox"("status", "send_at");

-- CreateIndex
CREATE INDEX "mail_outbox_user_id_status_idx" ON "mail_outbox"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "mail_labels_user_id_name_key" ON "mail_labels"("user_id", "name");

-- CreateIndex
CREATE INDEX "mail_uploads_user_id_created_at_idx" ON "mail_uploads"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "mail_accounts" ADD CONSTRAINT "mail_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_folders" ADD CONSTRAINT "mail_folders_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mail_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mail_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_messages" ADD CONSTRAINT "mail_messages_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "mail_folders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "mail_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_labels" ADD CONSTRAINT "mail_labels_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail_uploads" ADD CONSTRAINT "mail_uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

