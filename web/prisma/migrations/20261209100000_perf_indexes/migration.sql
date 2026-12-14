-- Performance indexes for common filters, sorts and foreign keys (list pages, dashboard,
-- global search joins). Postgres does not index foreign keys automatically.
-- IF NOT EXISTS keeps this safe to re-run. Generated from prisma/schema.prisma (@@index lines
-- marked 'perf: 20261209100000_perf_indexes').

-- CreateIndex
CREATE INDEX IF NOT EXISTS "clients_createdAt_idx" ON "clients"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "clients_status_idx" ON "clients"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "clients_owner_id_idx" ON "clients"("owner_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "clients_industryId_idx" ON "clients"("industryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "jobs_clientId_idx" ON "jobs"("clientId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "jobs_status_createdAt_idx" ON "jobs"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidates_status_idx" ON "candidates"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidates_createdAt_idx" ON "candidates"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidates_categoryId_idx" ON "candidates"("categoryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidates_industryId_idx" ON "candidates"("industryId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidate_jobs_jobId_idx" ON "candidate_jobs"("jobId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviews_candidateId_idx" ON "interviews"("candidateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviews_jobId_idx" ON "interviews"("jobId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviews_scheduledAt_idx" ON "interviews"("scheduledAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employees_status_idx" ON "employees"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employees_joiningDate_idx" ON "employees"("joiningDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "leaves_status_idx" ON "leaves"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payroll_year_month_idx" ON "payroll"("year", "month");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "outsourcing_employeeId_idx" ON "outsourcing"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "outsourcing_client_id_idx" ON "outsourcing"("client_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "documents_candidateId_idx" ON "documents"("candidateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "follow_ups_clientId_idx" ON "follow_ups"("clientId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "follow_ups_candidateId_idx" ON "follow_ups"("candidateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "follow_ups_deal_id_idx" ON "follow_ups"("deal_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "invoices_clientId_idx" ON "invoices"("clientId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "invoices_docType_status_idx" ON "invoices"("docType", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "invoices_issueDate_idx" ON "invoices"("issueDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "invoice_items_invoiceId_idx" ON "invoice_items"("invoiceId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "client_enquiries_status_idx" ON "client_enquiries"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "client_enquiries_createdAt_idx" ON "client_enquiries"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidate_registrations_status_createdAt_idx" ON "candidate_registrations"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "profile_requests_candidateId_idx" ON "profile_requests"("candidateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "candidate_edit_history_candidateId_createdAt_idx" ON "candidate_edit_history"("candidateId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "client_users_clientId_idx" ON "client_users"("clientId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "invoice_payments_date_idx" ON "invoice_payments"("date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "recurring_invoices_is_active_next_run_date_idx" ON "recurring_invoices"("is_active", "next_run_date");

