-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'EMIRATES_ID';
ALTER TYPE "DocumentType" ADD VALUE 'LABOUR_CARD';
ALTER TYPE "DocumentType" ADD VALUE 'WORK_PERMIT';
ALTER TYPE "DocumentType" ADD VALUE 'HEALTH_INSURANCE';
ALTER TYPE "DocumentType" ADD VALUE 'MEDICAL_FITNESS';
ALTER TYPE "DocumentType" ADD VALUE 'DRIVING_LICENSE';
ALTER TYPE "DocumentType" ADD VALUE 'EDUCATION';
ALTER TYPE "DocumentType" ADD VALUE 'BANK_LETTER';
ALTER TYPE "DocumentType" ADD VALUE 'NOC';
ALTER TYPE "DocumentType" ADD VALUE 'PHOTO';
ALTER TYPE "DocumentType" ADD VALUE 'TRAINING';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OtpPurpose" ADD VALUE 'EMPLOYEE_ACTIVATION';
ALTER TYPE "OtpPurpose" ADD VALUE 'EMPLOYEE_PASSWORD_RESET';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "accommodation" TEXT,
ADD COLUMN     "contract_end" TIMESTAMP(3),
ADD COLUMN     "contract_start" TIMESTAMP(3),
ADD COLUMN     "contract_type" TEXT,
ADD COLUMN     "date_of_birth" TIMESTAMP(3),
ADD COLUMN     "driving_license_expiry" TIMESTAMP(3),
ADD COLUMN     "driving_license_no" TEXT,
ADD COLUMN     "employment_type" TEXT NOT NULL DEFAULT 'OUTSOURCED',
ADD COLUMN     "exit_reason" TEXT,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "hourly_rate" DOUBLE PRECISION,
ADD COLUMN     "housing_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "insurance_expiry" TIMESTAMP(3),
ADD COLUMN     "insurance_policy_no" TEXT,
ADD COLUMN     "insurance_provider" TEXT,
ADD COLUMN     "labour_card_expiry" TIMESTAMP(3),
ADD COLUMN     "labour_card_no" TEXT,
ADD COLUMN     "last_working_day" TIMESTAMP(3),
ADD COLUMN     "manager_id" TEXT,
ADD COLUMN     "marital_status" TEXT,
ADD COLUMN     "medical_expiry" TIMESTAMP(3),
ADD COLUMN     "mol_person_code" TEXT,
ADD COLUMN     "notice_days" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "other_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "personal_email" TEXT,
ADD COLUMN     "probation_end" TIMESTAMP(3),
ADD COLUMN     "shift_id" TEXT,
ADD COLUMN     "transport_allowance" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "work_location" TEXT;

-- AlterTable
ALTER TABLE "attendance" ADD COLUMN     "approved_by_id" TEXT,
ADD COLUMN     "break_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "check_in_lat" DOUBLE PRECISION,
ADD COLUMN     "check_in_lng" DOUBLE PRECISION,
ADD COLUMN     "check_out_lat" DOUBLE PRECISION,
ADD COLUMN     "check_out_lng" DOUBLE PRECISION,
ADD COLUMN     "client_id" TEXT,
ADD COLUMN     "early_leave_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "late_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "regularize_reason" TEXT,
ADD COLUMN     "regularized" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shift_id" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "leaves" ADD COLUMN     "attachment" TEXT,
ADD COLUMN     "half_day" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reject_reason" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'ADMIN';

-- AlterTable
ALTER TABLE "outsourcing" ADD COLUMN     "billing_rate" DOUBLE PRECISION,
ADD COLUMN     "billing_type" TEXT NOT NULL DEFAULT 'MONTHLY',
ADD COLUMN     "client_id" TEXT,
ADD COLUMN     "hours_per_day" DOUBLE PRECISION NOT NULL DEFAULT 8,
ADD COLUMN     "overtime_rate" DOUBLE PRECISION,
ADD COLUMN     "site_location" TEXT,
ADD COLUMN     "supervisor_email" TEXT,
ADD COLUMN     "supervisor_name" TEXT;

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "document_no" TEXT,
ADD COLUMN     "issue_date" TIMESTAMP(3),
ADD COLUMN     "issuing_authority" TEXT,
ADD COLUMN     "replaces_id" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'ADMIN',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'VALID',
ADD COLUMN     "verified_at" TIMESTAMP(3),
ADD COLUMN     "verified_by_id" TEXT;

-- CreateTable
CREATE TABLE "employee_logs" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "changes" JSONB,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "actor_type" TEXT NOT NULL DEFAULT 'STAFF',
    "actor_id" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "grace_minutes" INTEGER NOT NULL DEFAULT 10,
    "work_days" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "overtime_after_hours" DOUBLE PRECISION NOT NULL DEFAULT 8,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheets" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "assignment_id" TEXT,
    "client_id" TEXT,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "regular_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtime_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "total_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "days_worked" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMP(3),
    "submitted_by" TEXT,
    "client_approved_at" TIMESTAMP(3),
    "client_approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "approved_by_id" TEXT,
    "reject_reason" TEXT,
    "invoice_id" TEXT,
    "payroll_id" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timesheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheet_entries" (
    "id" TEXT NOT NULL,
    "timesheet_id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overtime_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "task" TEXT,
    "description" TEXT,
    "location" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timesheet_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_policies" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "days_per_year" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "accrual" TEXT NOT NULL DEFAULT 'YEARLY',
    "carry_forward_max" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "min_service_months" INTEGER NOT NULL DEFAULT 0,
    "requires_document" BOOLEAN NOT NULL DEFAULT false,
    "gender" TEXT,
    "description" TEXT,
    "color" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_balances" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "policy_code" TEXT NOT NULL,
    "entitled" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "carried" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "adjusted" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taken" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_assets" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serial_no" TEXT,
    "value" DOUBLE PRECISION,
    "assigned_at" TIMESTAMP(3) NOT NULL,
    "returned_at" TIMESTAMP(3),
    "condition" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_cases" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'LOW',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "attachment" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_reviews" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "period_label" TEXT NOT NULL,
    "review_date" TIMESTAMP(3) NOT NULL,
    "reviewer_id" TEXT,
    "reviewer_name" TEXT,
    "rating" DOUBLE PRECISION NOT NULL,
    "scores" JSONB,
    "strengths" TEXT,
    "improvements" TEXT,
    "goals" TEXT,
    "client_feedback" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "performance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_accounts" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "password" TEXT,
    "refresh_token" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "invited_at" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "last_login" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_logs_employee_id_created_at_idx" ON "employee_logs"("employee_id", "created_at");

-- CreateIndex
CREATE INDEX "employee_logs_category_idx" ON "employee_logs"("category");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_name_key" ON "shifts"("name");

-- CreateIndex
CREATE INDEX "timesheets_status_idx" ON "timesheets"("status");

-- CreateIndex
CREATE INDEX "timesheets_client_id_idx" ON "timesheets"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "timesheets_employee_id_period_start_period_end_key" ON "timesheets"("employee_id", "period_start", "period_end");

-- CreateIndex
CREATE INDEX "timesheet_entries_timesheet_id_date_idx" ON "timesheet_entries"("timesheet_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "leave_policies_code_key" ON "leave_policies"("code");

-- CreateIndex
CREATE UNIQUE INDEX "leave_balances_employee_id_year_policy_code_key" ON "leave_balances"("employee_id", "year", "policy_code");

-- CreateIndex
CREATE INDEX "employee_assets_employee_id_idx" ON "employee_assets"("employee_id");

-- CreateIndex
CREATE INDEX "employee_cases_employee_id_idx" ON "employee_cases"("employee_id");

-- CreateIndex
CREATE INDEX "performance_reviews_employee_id_idx" ON "performance_reviews"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_accounts_employee_id_key" ON "employee_accounts"("employee_id");

-- CreateIndex
CREATE INDEX "attendance_date_idx" ON "attendance"("date");

-- CreateIndex
CREATE INDEX "leaves_employeeId_startDate_idx" ON "leaves"("employeeId", "startDate");

-- CreateIndex
CREATE INDEX "documents_employeeId_idx" ON "documents"("employeeId");

-- CreateIndex
CREATE INDEX "documents_expiryDate_idx" ON "documents"("expiryDate");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outsourcing" ADD CONSTRAINT "outsourcing_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_logs" ADD CONSTRAINT "employee_logs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "outsourcing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entries" ADD CONSTRAINT "timesheet_entries_timesheet_id_fkey" FOREIGN KEY ("timesheet_id") REFERENCES "timesheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balances" ADD CONSTRAINT "leave_balances_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_assets" ADD CONSTRAINT "employee_assets_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_cases" ADD CONSTRAINT "employee_cases_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_accounts" ADD CONSTRAINT "employee_accounts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

