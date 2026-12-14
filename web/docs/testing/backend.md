# Backend testing report — production-readiness pass

**Scope:** every API route under `src/app/api/**` (398 `route.ts` files) and the controllers/services in `src/server/**`.
**Dates:** 10–14 Dec 2026.
**Result in one line:** No privilege leaks or 500s from real bugs were found in the routes that were swept. All the end-to-end business flows tested pass. Six issues were fixed: two revenue-calculation bugs and one cache-invalidation bug (B1–B3), a broken test-cleanup helper (B4), invoice top-clients counting drafts (B5) and leave updates accepting an invalid status (B6). **Every API test-suite file now passes after the fixes** (see §3 and §12). A few areas were only partly covered because the dev machine ran short of disk and was heavily loaded; each one is marked **NOT TESTED** or **PARTIAL** below.

---

## 1. Environment

| Item | Value |
|---|---|
| App | Next.js 14.2.3 App Router, Prisma 7 (`@prisma/adapter-pg`), PostgreSQL (local `alkhadim_db`, demo data with `demo_` ids) |
| Servers | Dev server `:3100` (shared with the UI/portal agents, `MAIL_DRY_RUN=true`). Test server `:3200` (`npm run test:server`, build dir `.next-test`, rate limit off, started with `MAIL_DRY_RUN=true`) |
| Email | `MAIL_DRY_RUN=true` on both servers: every email went to the JSON transport (logged, never delivered). The SMTP "test settings" endpoint was never called. |
| AI | A real OpenAI key is saved in `site_config.ai` (enabled, public widget enabled). One real question was asked; no proposed action was ever confirmed; every conversation created was deleted. |
| Machine | Heavily loaded (load average 6–13, iCloud-synced repo with on-demand file eviction). The disk briefly filled up (ENOSPC), which took down both dev servers mid-run. Latencies below are dev-mode figures and include on-demand compilation. They say nothing about production speed. |
| Accounts | Super admin `admin@alkhadim.ae` (password and role never changed). Demo staff: admin, manager, recruiter, hr, accountant, viewer, sales (custom role "Sales Executive"), custom (per-user permissions). Portals: `company.demo` / `candidate.demo` / `employee.demo` at first. After the portals agent asked, these were swapped for other demo users: `sameer.joseph.portal@example.com` (company), `rahul.sharma.k13@example.com` (candidate) and a temporary portal account on `demo_emp_001` (since removed). |

## 2. Method

1. **Existing API suite**: `npm run test:api` (47 files, `tests/api/*.test.ts`) against `:3200`.
2. **GET route sweep**: every route exporting GET was called with ids from the demo data, as the right principal (staff / company / candidate / employee). The status and latency were recorded. Each was called twice: once cold (includes compilation) and once warm.
3. **RBAC sweep**: 57 representative endpoints × 9 staff principals. For create endpoints an empty body is sent, so "allowed" shows up as a 400 validation error and "denied" as a 403. The results were compared with `ROLE_PRESETS`, the custom role and the per-user permissions. Cross-principal and IDOR checks used demo ids that belong to other companies, candidates and employees.
4. **End-to-end flows** through the API, on new records named `QA …` / `qa+…@example.com` (or on demo rows that were restored afterwards).
5. **Code review** of the risky areas named in the brief: http.ts audit hook, auth/permission caches, users/roles anti-escalation, AI tool gating, analytics collect, audit redaction.

---

## 3. Test-suite results

| Run | Pass | Fail | Notes |
|---|---|---|---|
| Run 1 (before fixes) | 102 of 148 executed | 15 (+31 files cancelled) | Interrupted by the ENOSPC outage. All failures from "candidates RBAC" onwards were connection timeouts, not bugs. The real failures were in **ai** (6) and **attendance** (6), analysed below. |
| Run 2 (after fixes, clean `.next-test`) | Every file from `activities` to `client-users` passed: activities, ai, attendance, auth, bank accounts, budgets, candidate portal, candidate-tracking (+RBAC/CSV), candidates (+RBAC), categories (+RBAC), company portal, client-users | `clients`, `dashboard` | Stopped after `dashboard` when the session ended. Both failures are fixed and were re-run (run 3/4). |
| Run 3/4 (targeted: clients, reports, dashboard, attendance) | 52 / 52 | 0 | Re-run of every file touched by a fix. |
| Run 5 (the 24 files from `deals` to `users`) | 306 / 343 | 22 (+15 cancelled inside `payroll`) | Every failure was an intentional behaviour change from the HR, email and recruitment revamps, except B5 and B6. See §3.1. |
| Run 6/7 (the 8 files that failed in run 5) | 151 + 32, all pass after updates | 0 | After the test updates and fixes B5/B6. `leave` was re-run once more (9/9) after its cleanup fix. |

**Coverage:** every file in `tests/api/` passed in at least one run after the fixes (runs 2–7). **NOT TESTED:** a single uninterrupted `npm run test:api` of all files in one go. The runs were split because of the disk outage and machine load. Run it once on CI or a quiet machine before go-live.

### 3.1 Failures analysed and what was done

| Test | Cause | Action |
|---|---|---|
| `ai › not configured › staff chat … 503` and `public chat … 503` | The test assumes no AI key is saved, but this database has a real one, so the chat really answered (HTTP 200). The four later AI failures (conversation counts, hourly limit, delete) came from the extra conversation this created. | **Test updated (environment guard):** the two "not configured" tests skip themselves when a real key is saved. They would otherwise spend real API calls. The behaviour is correct. |
| `attendance` ×6 | **Intentional behaviour change** from the HR attendance revamp (`src/server/hr/attendance.ts`). Hours are now computed from check-in/out and the shift. Future days can only be pre-marked as leave, holiday or weekend. An unknown employee returns 404. Bulk import now saves row by row and returns `{ imported, errors[] }` instead of all-or-nothing. | **Tests updated** to the new rules. |
| `clients › regression: detail pendingRevenue …` | Broke because of fix B1: it encoded the old, wrong status-based totals, where drafts counted as revenue and PARTIALLY_PAID was ignored. | **Test updated.** It now also asserts that `analytics.revenue` equals the `financials` block and that a part payment moves money from pending to paid. |
| `reports › pending revenue …` | Same as above, for fix B2. | **Test updated** (adds a PARTIALLY_PAID case). |
| `reports` (whole file) | `before()` marked attendance in year 2097, which is now blocked as a future date. | **Test updated:** uses year 2001. |
| `dashboard › RBAC: needs dashboard view …` | **Real bug B3**: a permission change did not reach other routes' auth cache. | **Fixed** (see §7). |
| `email-campaigns` ×2 | **Intentional:** campaign emails are now wrapped in the branded frame with an unsubscribe footer and open/click tracking. | **Tests updated:** they check that the escaped body appears inside the frame, the unsubscribe link is present and no raw `<script>` remains. |
| `employees › gets one employee…` | **Intentional (HR revamp):** the employee detail no longer embeds `attendances`/`leaves`/`payrolls`; those have their own endpoints. The detail now returns `documents`, `assets`, `cases`, `reviews`, `compliance` and `pay`. No UI code reads the removed keys. | **Test updated.** |
| `invoices › stats` | **Intentional:** KPIs count issued invoices only, so drafts are excluded, as in B1/B2. `topClients` still included drafts (**bug B5**). | **Fixed B5**; test updated (230 instead of 237). |
| `invoices › creating as PAID sets paidDate` | **Intentional:** a zero-value invoice can no longer be marked paid (400). | **Test updated:** the invoice now has an item. |
| `leave` ×4 | **Intentional (leave engine rewrite):** working days are computed from the dates, so `days` is ignored and weekends don't count. Overlapping leave → 409; unknown employee → 404; balance is enforced (422); rejecting needs a reason. One real gap: `PUT /leave/:id` with `status: "BOGUS"` returned 200 (**bug B6**). | **Fixed B6**; tests updated: weekday dates, UNPAID leave for the RBAC case, a reason on reject, plus new checks for weekend-only (400) and overlap (409). The test cleanup now purges the employee directly, because an approved leave can't be deleted and it writes attendance rows. This had leaked 2 test employees; they were removed. |
| `payroll` (whole file) | `before()` marked attendance in 2098 (future dates are now blocked). Overtime now uses UAE Labour Law Art. 19's **1.25×** normal rate instead of 1.5×. | **Tests updated:** year 2002, employees joined in 2001, amounts −20 (overtime 100, net 5,200). |
| `profile-shares › request interview` | **Intentional:** with the recruitment setting `lockShortlisted` (on by default), a SHORTLISTED candidate cannot go back to interview (409). | **Test order updated:** request interview, then shortlist. |
| `site-config › public sections` | **Intentional:** the page builder added the public `homepage` section. The no-secrets regression test still passes. | **Test updated.** |
| `users` ×9 | **Intentional:** a `customRole` must name an existing custom role (400 otherwise). `?role=` now lists only users without a custom role; use `?customRole=` for the others. The 8 later failures cascaded from the first. | **Tests updated:** the test creates and deletes its own custom role and checks both filters. |
| `clients` / `dashboard` file-level failure after the fix | Test helper `purgeClient` could not delete invoices that have payments (`invoice_payments` is ON DELETE RESTRICT), so test data leaked. | **Helper fixed** (`tests/api/_crmdb.ts`): removes payments, credit notes and their journal entries first. |

### 3.2 Targeted re-run after all fixes

Run 3/4 (attendance, clients, dashboard, reports): **52 tests, 52 pass, 0 fail, 0 cancelled.** See also §12.

---

## 4. GET route sweep (222 GET routes)

Swept on `:3100` (dev). A first pass was lost to the disk outage: about 190 routes returned `500 Internal Server Error` in about 15 ms, which was the dev server failing, not route code. Those are excluded, and the affected routes were re-run.

**Summary per module.** Latency is the warm call in dev mode; cold calls were 2–120 s because of compilation on the loaded machine.

| Module | Routes | Result | Warm latency (typical) |
|---|---|---|---|
| accounting (accounts, journal, ledger, trial-balance, P&L, balance-sheet, cash-flow, AR-aging, VAT return, statement, payments, credit notes, recurring, settings, summary) | 17 GET | all 200 (ledger needs `?accountId`, otherwise 400) | 0.1–1.5 s. Balance sheet up to 25–41 s under load; look at this on production hardware. |
| activities | 1 | 400 without `clientId`/`dealId` (by design) | <1 s |
| ai-assistant / ai-settings | 5 | 200; `ai-settings/models` needs `?provider` (400 otherwise) | <1 s |
| analytics | 3 | 200 | 15–27 s under load |
| attendance / shifts / timesheets / leave / leave-policies / hr/* | ~25 | 200 | <2 s |
| audit-logs | 5 | 200. `audit-logs/export` timed out once during the outage; it later returned 200 in 18 s. | |
| auth/me, candidate-auth/*, client-auth/*, employee-portal/* | ~30 | 200. Downloads of demo files return 404 "File not found" because the seeded demo documents have no file on disk (data, not code). | <3 s |
| candidates / candidate-tracking / profile-changes / registrations | ~15 | 200. `candidates/profile/demo_cand_001` 404 (profile not public). `candidate-tracking/sample-csv` needs `?industry`. **`candidate-tracking/[id]/export-csv` did not answer within 300 s on two separate runs; see risk R1.** | 60 s (list) under load |
| clients / deals / tasks / follow-ups / enquiries / crm | ~15 | 200 | <2 s |
| dashboard/stats, dashboard/overview | 2 | 200. One 500 during load was a pg pool "timeout exceeded when trying to connect"; the re-run gave 200 in 26 s. | |
| documents / document-requests / client-documents | ~10 | 200; 404 for demo rows without a file; `document-requests` needs `candidateId` | |
| emails/* (templates, groups, campaigns, automations, suppressions, overview, theme, identities, settings, scheduled) | ~20 | 200. `filter-meta/[recipientType]` expects an upper-case enum (`CANDIDATES`); lower case gives 400. | |
| invoices / invoice-templates / bank-accounts / budgets / expenses / payroll | ~15 | 200 | |
| jobs / interviews / profile-shares / outsourcing / onboarding-documents / recruitment-settings | ~15 | 200 | |
| pages / seo / site-config / search / system / users / roles / health | ~20 | 200 | |
| email/t/*, client-auth/accept-invite/[token] | 3 | **NOT TESTED** (need real one-time tokens) | |

**No 500 was caused by route code.** Every non-2xx response was a deliberate 400/404 for missing parameters or missing demo files. The full per-route table was kept in the run logs; those were lost when the scratch directory was cleared after the session ended, so this summary per module is the record.

## 5. RBAC matrix

All 57 endpoint rows × 9 principals matched the matrix in `src/lib/permissionMatrix.ts`: **0 mismatches** in the rows completed before access tokens expired. For the remaining rows (`users create` onwards) the tokens expired mid-run; those rows were re-checked through the flows in §6 (users/roles, system, audit, AI settings).

| Endpoint | super | admin | manager | recruiter | hr | accountant | viewer | sales (custom role) | custom (per-user) |
|---|---|---|---|---|---|---|---|---|---|
| dashboard stats | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| candidates list / create | ✔/✔ | ✔/✔ | ✔/✔ | ✔/✔ | ✗/✗ | ✗/✗ | ✔/✗ | ✔/✗ | ✔/✔ |
| candidate delete | ✔ | ✔ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| jobs list / create | ✔/✔ | ✔/✔ | ✔/✔ | ✔/✔ | ✗/✗ | ✗/✗ | ✔/✗ | ✔/✗ | ✔/✔ |
| clients & deals list / create | ✔/✔ | ✔/✔ | ✔/✔ | ✔/✗ | ✗/✗ | ✔/✗ | ✔/✗ | ✔/✔ | ✔/✗ |
| interviews list / create | ✔/✔ | ✔/✔ | ✔/✔ | ✔/✔ | ✗/✗ | ✗/✗ | ✗/✗ | ✗/✗ | ✔/✔ |
| interview credentials (status view*) | ✔ | ✔ | ✔ | ✔ | ✗ | ✗ | ✗ | ✗ | ✔ |
| employees list / create | ✔/✔ | ✔/✔ | ✔/✗ | ✗/✗ | ✔/✔ | ✔/✗ | ✗/✗ | ✗/✗ | ✗/✗ |
| attendance list / create | ✔/✔ | ✔/✔ | ✔/✗ | ✗/✗ | ✔/✔ | ✗/✗ | ✗/✗ | ✗/✗ | ✗/✗ |
| leave list | ✔ | ✔ | ✔ | ✗ | ✔ | ✗ | ✗ | ✗ | ✗ |
| payroll list / process | ✔/✔ | ✔/✔ | ✗/✗ | ✗/✗ | ✔/✗ | ✔/✔ | ✗/✗ | ✗/✗ | ✗/✗ |
| documents list | ✔ | ✔ | ✔ | ✔ | ✔ | ✗ | ✗ | ✗ | ✗ |
| enquiries list | ✔ | ✔ | ✔ | ✗ | ✗ | ✗ | ✗ | ✔ | ✔ |

\* `GET /interviews/:id/credentials` needs only `interviews.view` and returns status metadata only (`staffView()` never includes the username or password). Setting, revoking and resending credentials needs `interview_credentials.manage`, which is SUPER_ADMIN-only by default. This is correct.

Further checks, all **PASS**:

- **Accountant** can approve and pay payroll; **HR** gets 403 on payroll approval.
- **ADMIN** gets 403 on `POST /roles`, user delete and `/audit-logs`.
- Only SUPER_ADMIN reaches `/system/*`, `/audit-logs*`, `/ai-settings*` and `/ai-assistant/audit/*`. This is also covered by the passing `ai` and `auth` suites.
- **Cross-principal tokens** (code review plus the `auth`, `candidate-auth` and `client-auth` suites):
  - every staff guard rejects tokens that carry `type`;
  - every portal guard checks its own `type`;
  - staff token → portal API: 401;
  - portal token → staff API: 401 (verified live: a staff token on `POST /employee-portal/leave` gives 401).
- **IDOR**, verified live:
  - Company portal:
    - the share detail hides fields that were not shared (email and phone not returned);
    - a share is looked up together with its `clientId` (`share.clientId !== client.id` → 404);
    - responding after a withdraw gives 410.
  - Employee portal: payslips, timesheets and documents are all scoped to `employeeId` in the service layer.
  - Candidate portal: document requests are scoped to `candidateId`.
  - The full IDOR list in the RBAC script (other client's share, document, timesheet and export; other employee's payslip, timesheet and document; other candidate's document request and profile change) was **PARTIAL**. Its run was cut short by token expiry, so those rows rely on code review plus the portal suites, which passed.
- **AI conversations:** another staff user gets 403 when reading a conversation (verified live).

## 6. End-to-end flows

All flows ran on `:3200` (rate limit off, dry-run mail), except the final re-checks, which ran on `:3100`.

### 6.1 CRM — **PASS** (all steps)
Steps:
- Validation 400s: client with no fields; bad email; contact with a bad email; deal with no title; invalid stage.
- Create client → add contact → create deal → move LEAD → QUALIFIED → PROPOSAL → NEGOTIATION → WON. Result: WON, probability 100, `actualCloseDate` set.
- Deal stats.
- Task: create (the field is `subject`, not `title`) → complete → `isCompleted=true`, `completedAt` set; completing again is idempotent.
- Activities by client.
- Public enquiry → convert. This created client, contact and deal; converting again gives 400.
- CRM dashboard.

### 6.2 Invoicing & accounting — **PASS**
Steps:
- Trial balance balanced before the test (Dr = Cr = 3,736,436.82).
- Validation 400s: invoice without client; unknown client; `qty:'abc'`; payment above the balance; payment without an amount.
- Invoice 2 × 1,000 + 5% VAT = **2,100** ✔ → marked SENT → emailed through `/emails/send` (dry run: "Email sent", nothing delivered).
- Part payment 1,000 → **PARTIALLY_PAID**.
- Client detail: `analytics.revenue` equals `financials` (billed 420,892.50 / paid 307,757.50 / outstanding 113,135 / overdue 78,225) ✔. This verifies fix B1.
- Credit note 100 + 5% → credited 105, status still PARTIALLY_PAID.
- Final payment 995 → **PAID**.
- Voiding the credit note sets the invoice back to PARTIALLY_PAID, with credited back to 0.
- Trial balance balanced after every step. After all tests, **0 unbalanced journal entries** in the whole ledger.
- Ledger (AR), statement, AR aging, VAT return, P&L, balance sheet: all 200. Invoice duplicate: 201.
- Deleting a PAID invoice gives **409** with a clear message.
- **PDF download:** **NOT TESTED as an API.** Invoice PDFs are generated in the browser (`printEngine.ts` / `PrintPreview.tsx`); there is no server PDF route.

### 6.3 Expenses — **PASS**
Steps:
- Missing fields → 400.
- Create (DRAFT, `EXP-2026-0120`).
- Pay before approval → 400.
- Approve → pay → PAID. Stats work; trial balance balanced.

### 6.4 Journal entries — **PASS**
Steps:
- Unbalanced entry → 400; single-line entry → 400; unknown account → 400.
- Balanced entry → 201 → read back → reverse (201).
- Trial balance balanced.

### 6.5 Payroll — **PASS**
Steps:
- New QA employee (basic 6,000 + housing 1,000), Nov 2026, only that employee: invalid month → 400; `employeeIds` not an array → 400.
- Generate → PROCESSED, gross 7,000.
- Pay before approval → 400. HR approving → 403. Accountant approves → pays → **PAID**. Paying twice → 400.
- Payroll summary report works; trial balance balanced.

### 6.6 Recruitment — **PASS** (30 steps)
Steps:
- Job: validation 400s (empty; salaryMin > salaryMax) → create → publish (appears in `/jobs/public`) → unpublish.
- Candidate: validation 400s (empty; bad email) → create → duplicate email → **409**.
- Apply to the job → applying twice → 409 → application moved to SHORTLISTED.
- Interview: missing date → 400 → schedule → reschedule (persisted) → bad rating → 400.
- Share the profile to the client (portal).
- Company portal: sees the share; unshared email/phone hidden; invalid action → 400; interview request without interviewer emails → 400; requests an interview (dry-run mail) → shortlists. The admin view shows SHORTLISTED.
- Withdraw → company response afterwards → **410**.
- Tracking list and pipeline report.

### 6.7 HR — **PASS**
Steps:
- Employee: validation 400s (empty; `basicSalary:'abc'`) → create → read → update → gratuity → logs.
- Document upload, a small PDF (201). Upload without a file → 400. `.exe` → 400 "File type not allowed". Download returns the bytes.
- Employee portal:
  - "today" works;
  - clock in → 409 "Already checked in today" (the demo employee was already clocked in);
  - clock out works (this demo attendance row was restored afterwards);
  - month attendance works.
- Leave:
  - balances work;
  - validation 400s (missing type; end before start);
  - check → request 15–16 Dec (201);
  - a staff token on the portal leave API → 401;
  - **HR approves → ANNUAL `taken` 12 → 14** ✔;
  - approving twice → 400;
  - admin cancels → balance back to 12 ✔.
- Timesheet:
  - portal submits the December DRAFT timesheet;
  - HR approves → APPROVED;
  - export works;
  - reopen → back to DRAFT (the demo state was restored).

### 6.8 Emails — **PASS**
Steps:
- Template: validation 400s (missing fields; bad category) → create → duplicate.
- Group: missing name → 400 → create → add member.
- Campaign: missing html → 400; CUSTOM with an empty list → 400 → create campaign targeting the group → audience preview → **send test (dry run)**.
- Scheduling: a date in the past → 400 → schedule for +2 days → editing while scheduled → 400 → **cancel → CANCELLED, sentCount 0**.
- History and overview.

### 6.9 Users & roles (anti-escalation) — **PASS**
Steps:
- SUPER_ADMIN creates a custom role; ADMIN creating a role → 403.
- Create a user with the custom role. Weak password → 400; bad role → 400; duplicate email → 409.
- The custom-role user can list candidates, gets 403 on invoices and 403 on creating a candidate.
- A MANAGER with `users.create` **cannot**:
  - create an ACCOUNTANT (403);
  - create a SUPER_ADMIN (403);
  - grant finance through per-user permissions (403);
  - edit the super admin (403);
  - raise their own permissions (403).

  They **can** create a user within their own permissions (201).
- ADMIN cannot delete users (403).
- **Deactivating a user makes their token fail immediately (401)**. This needed fix B3.

### 6.10 Audit logs — **PASS**
- User create logged: `CREATE`, actor `admin@alkhadim.ae`, summary "Created user QA User …".
- Toggle-active logged with actor and summary. Logins logged with actor role.
- **Login body stored with `"password":"[REDACTED]"`**; the plain password appears nowhere in the entry.
- The denied escalation attempt was logged as "Permission denied: POST /api/users" with the manager as actor.
- ADMIN → `/audit-logs` gives 403. The CSV export works (200).

### 6.11 System health — **PASS** (with findings)
`/system/health` returns 200 with 12 pass, 7 warn, 3 fail, 1 info. The fails and warns are configuration items for the operator (see §9), not code errors. Public `/health` returns 200.

### 6.12 Analytics — **PASS**
`collect` returns 204 for a valid page view (one row written, then deleted) and 204 for a garbage body; it never errors. Overview, realtime and business reports all return 200.

### 6.13 AI assistant — **PASS**
- One question ("How many open jobs…"): the SSE stream used the jobs tool and answered, with no error event.
- Another staff user reading the conversation → 403.
- The conversation was deleted. No proposed action was ever confirmed.
- Code review: tools are filtered by module permission before the model sees them and checked again at execution, and a staff tool without a permission fails closed.

### 6.14 Search & exports — **PASS / PARTIAL**
- Global search works for super admin, viewer (finance scopes hidden) and an empty query.
- Exports: audit-log CSV ✔, timesheet export ✔.
- Candidate-tracking CSV export **did not respond (R1)**. Its suite test (`candidate-tracking RBAC and CSV safety`) passes on `:3200`, so it may be a dev-server compile hang. It was not reproduced in isolation.

### 6.15 Validation (400 vs 500)
Every validation probe in the flows above returned 400 with a readable message. **NOT TESTED:** the planned automated "bogus id / empty body / malformed JSON on every mutating route" sweep. The script was written but not run because of the outage and the time limit. Code review note (R3): only controllers that catch Prisma errors map them; elsewhere a P2025/P2002 thrown by Prisma would become a 500.

## 7. Bugs found and fixed

| # | Severity | Bug | Root cause | Fix | Files |
|---|---|---|---|---|---|
| B1 | High (wrong money figures) | The client detail's `analytics.revenue` and `revenueByMonth`, and the client list's `totalRevenue`/`paidRevenue`, disagreed with the `financials` block. PARTIALLY_PAID invoices counted as neither paid nor pending; drafts, cancelled invoices and quotes counted as revenue; credit notes were ignored. | `OUTSTANDING_STATUSES = ['SENT','OVERDUE']` and totals summed `totalAmount` by status. | Use issued tax invoices only. Paid = `amountPaid`, pending = open balance (total − paid − credited), overdue = balance of past-due or OVERDUE invoices. `financials.overdue` uses the same rule. `OUTSTANDING_STATUSES` removed. | `src/server/controllers/clients.controller.ts` |
| B2 | High (same bug, reports) | `/reports/overview` KPIs and `/reports/revenue` (summary and monthly) had the same status-based totals, including drafts and quotes. | Same as B1. | Same balance-based logic, filtered with `ISSUED_INVOICE_WHERE`. | `src/server/controllers/reports.controller.ts` |
| B3 | High (security) | Revoking access did not take effect at once: deactivated users, changed permissions and changed roles kept working on other routes for up to 10 s (user cache) or 60 s (custom-role cache). | Next bundles each route separately (in dev and in production), so the module-level `Map` caches in `auth.ts` and `permissions.ts` existed once per route bundle. `invalidateStaffCache()` / `invalidatePermissionCache()`, called from the users and roles routes, only cleared their own copy. | Both caches now live on `globalThis` (the same pattern `src/lib/prisma.ts` uses for the pool). Verified live: deactivate → 401 on the next call. | `src/server/auth.ts`, `src/server/permissions.ts` |
| B5 | Low (wrong figure) | `/invoices/stats` `topClients` included DRAFT and CANCELLED invoices, while the KPIs on the same page count issued invoices only. | The `groupBy` had no status filter. | Added a filter that excludes DRAFT and CANCELLED. | `src/server/controllers/invoices.controller.ts` |
| B6 | Low (validation) | `PUT /leave/:id` with an unknown `status` (for example `BOGUS`) returned 200 and silently ignored it. | The controller stripped `status` unless it was APPROVED, REJECTED or CANCELLED. | Returns 400 for any status other than PENDING, APPROVED, REJECTED or CANCELLED. | `src/server/controllers/leave.controller.ts` |
| B4 | Low (test hygiene) | The test helper `purgeClient` failed when a test invoice had payments, leaking test clients, invoices and journal entries into the DB. | `invoice_payments` is ON DELETE RESTRICT. | The helper deletes payments, credit notes and their journal entries first. | `tests/api/_crmdb.ts` |

Test updates were made where the behaviour change was intentional: `tests/api/attendance.test.ts`, `ai.test.ts` (environment guard), `clients.test.ts`, `reports.test.ts`, `email-campaigns.test.ts`, `employees.test.ts`, `invoices.test.ts`, `leave.test.ts`, `payroll.test.ts`, `profileShares.test.ts`, `siteConfig.test.ts`, `users.test.ts` (see §3.1). All changed files type-check (`tsc` with a temporary tsconfig, exit 0).

**No UI change is required.** The response shapes are the same; only the numbers are now correct. The client page's revenue tiles and the revenue report will show smaller "total" figures, because drafts and quotes are no longer counted, and correct paid/pending figures.

## 8. Single-session behaviour (portal and staff refresh tokens)

Every account type stores **one** `refreshToken` column: staff `users`, `client_users`, `candidate_accounts` and `employee_accounts`. A new login replaces it, so signing in on a second device or browser ends the first session within 15 minutes, when its access token expires and the refresh fails. Logout clears it.

**Decision: documented as intended for go-live; not changed now.** Supporting several sessions needs a schema change: a `refresh_tokens` table with token families, device labels and revocation, plus migrations and changes to all four auth controllers. That is too large and risky to add in a pre-launch QA pass. The current behaviour is safe: it fails closed, and logout and password reset revoke everything.

**Recommendation:** after launch, add a `RefreshToken` table (id, principal type/id, hash, family, userAgent, expiresAt, revokedAt), rotate per family, and offer "sign out other sessions".

**Impact during testing:** logging in as `company.demo`, `candidate.demo`, `employee.demo` or `admin@alkhadim.ae` logs out any other agent using the same account. Use different demo users per agent.

## 9. Remaining known issues and risks

| # | Risk | Notes |
|---|---|---|
| R1 | `GET /candidate-tracking/:id/export-csv` hung (no response in 300 s) twice on `:3100` | It passes in the suite on `:3200`. It may be a dev compile or iCloud stall, but it needs one check on a production build (`next build && next start`) before go-live. **PARTIAL.** |
| R2 | **Currency is "INR" in General settings** for a UAE company | Not changed, as instructed. Invoices default to `USD` when no currency is given (`DEFAULTED_TEXT.currency`), while the client timeline hard-codes "AED". Set the company currency to AED in Settings → General before go-live, and check the invoice default. |
| R3 | Prisma errors that a controller doesn't catch (P2025 not found, P2002 unique, P2003 FK, invalid id format) become **500** responses | Many controllers map them themselves. A central mapping in `handler()` (`src/server/http.ts`: P2025→404, P2002→409, P2003→409/400, `PrismaClientValidationError`→400) would be a small, safe hardening. Not done, because the mutation sweep that would have shown which routes are affected was **NOT TESTED**. |
| R4 | The login rate limiter keys on `X-Forwarded-For` (`clientIp()`), which a client can spoof | Safe only behind a proxy that overwrites the header (nginx/Cloudflare). Document this in the deployment guide, or trust XFF only from a known proxy. The limiter is also in-memory and per process. |
| R5 | Other settings caches (AI settings 30 s TTL, SMTP settings) are also per route bundle | Changes in Settings may take up to the TTL to apply to other routes. Acceptable, but they could be moved to `globalThis` like B3. |
| R6 | Manual attendance overtime is recomputed on a partial update | If staff set `overtime` by hand and later edit only `hoursWorked` on a record that has clock times, the overtime is recomputed from the times. Confirm with HR that this is intended. |
| R7 | Seeded demo documents have no files on disk | Downloads return 404 "File not found" (handled correctly). Not an issue for production data. |
| R8 | Slow reports under load | Balance sheet 25–41 s and analytics 15–27 s were measured on an overloaded dev machine. Re-measure on production hardware; consider caching the balance sheet. |
| R9 | `/system/health`: 3 fail and 7 warn | These are configuration items (for example storage on local disk rather than R2, email DNS/SPF/DMARC, `NEXT_PUBLIC_SITE_URL`/env items). Review them in Admin → System → Health before go-live. The exact check names were not recorded. |
| R11 | The overtime rate changed from 1.5× to 1.25× (UAE Art. 19; 1.5× stays for night and rest-day work) | Intentional per the code comment in `src/server/hr/payrollTime.ts`. Confirm with HR and payroll before the first live payroll run. |
| R10 | `ai.test.ts` "not configured" tests skip when a real key is saved | Run the suite once against a database without an AI key (CI) to keep that path covered. |

## 10. Recommendations before go-live

1. Run the whole suite once without interruption (CI or a quiet machine): `MAIL_DRY_RUN=true npm run test:server`, then `npm run test:api`. Every file has passed, but in separate runs (§3).
2. Smoke-test a production build (`next build && next start`): tracking CSV export (R1), reports latency (R8), and cache invalidation (B3) in the bundled server.
3. Set the company currency to AED and check the invoice default currency (R2).
4. Deploy behind a proxy that overwrites `X-Forwarded-For` (R4).
5. Add central Prisma error mapping in `handler()` (R3), then run the mutation sweep (bogus ids, empty and malformed bodies on every POST/PUT/PATCH/DELETE).
6. Plan multi-session refresh tokens (§8).
7. Clear the System → Health fails and warnings (R9).

## 11. Cleanup

Deleted and verified with zero rows left:

- **QA records:** clients (2), contact, deals (2), task, enquiry, invoices (4) with payments, credit note and journal entries, expense, manual journal and its reversal, payroll record, employees (2), employee document, leave, job, candidate, interview, profile share, users (3), custom role, templates (2), group, campaign, analytics event, AI conversation, and the temporary portal account on `demo_emp_001`.
- **Leftover test-suite data** from the interrupted runs: 11 `@example.test` clients, 6 users and 1 candidate. From runs 5–7: 2 leave-test employees with their leaves and attendance, and 1 stale `Test Role …` custom role. Final check: 0 `@example.test` users, clients, employees or candidates; 0 test custom roles; 0 far-future or 2002 attendance, leave or payroll rows; 0 unbalanced journal entries.
- **Ledger check:** 0 unbalanced journal entries.
- **Demo rows touched and restored:** `demo_att_20_20261210` (clock-out reverted) and timesheet `demo_ts_12_202612` (back to DRAFT). The cancelled test leave was deleted, so balances are unchanged.
- **Servers and files:** test server stopped; `.next-test` deleted; temporary tsconfig and scratch scripts deleted.

## 12. Addendum — re-runs after all fixes

| Run | Files | Tests | Pass | Fail | Cancelled |
|---|---|---|---|---|---|
| 3/4 | attendance, clients, dashboard, reports | 52 | 52 | 0 | 0 |
| 5 | the 24 files from deals to users (first run after the revamp) | 343 | 306 | 22 | 15 |
| 6 | email-campaigns, employees, invoices, leave, payroll, profileShares, siteConfig, users | 151 | 145 | 6 | 0 |
| 7 | payroll, users (after the overtime-rate and role-filter test updates) | 32 | 32 | 0 | 0 |
| 7b | leave (after the cleanup fix) | 9 | 9 | 0 | 0 |

Files that passed in run 5 with no changes: deals, document-requests (+RBAC), documents, email groups, email templates, emails, enquiries, expenses, follow-ups, industries (+RBAC), interviews (+RBAC), jobs (+RBAC), otp, outsourcing, profile-shares RBAC, registrations (+RBAC), roles, site-config RBAC.

Type-check after the last code changes (B5, B6): `tsc` with a temporary tsconfig over `src/**`, 0 errors. The temporary tsconfig was deleted. The test server on :3200 was stopped and `.next-test` deleted. The dev server on :3100 was not touched.
