# Admin console UI — QA & production-readiness report

Scope: `src/app/admin/**`, `src/components/admin/**` (plus small client-side helpers in `src/lib/quickActions.ts` and `src/lib/api.ts`).
Date: December 2026. Tester: automated QA agent (admin-console UI owner).

> **Coverage warning.** This pass was cut short. The dev machine was heavily loaded: `fileproviderd` (iCloud sync of the repo, including `.next`) used about 100% CPU, the load average was 9–10, and a second `next dev` was running on :3200 from the same folder. First compiles took 30 s–4 min per route. During the run the disk filled up, the dev server returned 500 on every route, it was restarted twice, and the agent session was restarted once, which wiped the first crawl's raw data. Anything not marked as tested below is **NOT TESTED**.

---

## 1. Environment & method

| Item | Value |
|---|---|
| App | Next.js 14.2.3 (App Router) dev server, `http://localhost:3100`, `MAIL_DRY_RUN=true` |
| Browser | System Google Chrome (headless) driven by `playwright-core` 1.65 (one browser at a time) |
| Viewports | 1440×900 (desktop) and 390×844 (mobile) |
| Accounts | `admin@alkhadim.ae` (SUPER_ADMIN), `viewer.demo@example.com`, `manager.demo@example.com`. Portal accounts were not touched. |
| Data | Demo data (`demo_*` ids) |
| Scripts / screenshots | `/private/tmp/claude-501/s/214031285019/scratchpad/qa-admin/` (`verify.js`, `*.log`, `verify.jsonl`, `shots/*.jpg`). This is temporary storage and the first crawl's screenshots were lost in a session restart. |

Per page, the script checked:
- HTTP status
- uncaught page errors
- console errors
- 4xx/5xx API responses
- horizontal overflow of `<main>` (`scrollWidth − clientWidth`) at 1440 and 390
- skeletons/loaders resolving to data (wait for `networkidle`, then no `.skeleton` or `Loading…` left in `<main>`)
- a screenshot at both widths

Type-check: the changed files were checked with a temporary tsconfig extending `./tsconfig.json`, which was deleted afterwards. **0 errors.**

---

## 2. Page-by-page results

Legend:
- ✅ pass (status 200, no page/console errors, no failed API calls, no overflow, loaders resolve)
- 🔧 bug found and fixed (re-verified)
- ⚠️ issue left open
- ⛔ NOT TESTED

| Route | Status | Errors | Overflow 1440 / 390 | Loaders | Result |
|---|---|---|---|---|---|
| `/admin` (dashboard) | 200 | none | 0 / 0 | 9 widgets populated | ✅ |
| `/admin/analytics` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/attendance` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/audit-logs` | 200 | none on re-test (first run: `SyntaxError` chunk error while the disk was full) | 0 / 0 | ok | ✅ |
| `/admin/candidate-tracking` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/candidates` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/candidates/demo_cand_008` | 200 | none | 0 / **206 → 0** | ok | 🔧 header actions and tab bar overflowed on mobile |
| `/admin/candidates/import` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/candidates/registrations` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/crm` (clients) | 200 | none | 0 / 0 | skeleton for >90 s on the first run (`/api/clients` took ~20 s under load); fine on re-test | ✅ (slow API, see §7) |
| `/admin/crm/clients/demo_cli_025` | 200 | none | 0 / 0 | ok (77 s first compile) | ✅ |
| `/admin/crm/dashboard` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/crm/deals` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/crm/deals/demo_deal_018` | 200 | none | 0 / 0 | ok (first attempt hit the 240 s compile timeout) | ✅ |
| `/admin/crm/enquiries` | 200 | 401 on `/api/profile-changes/count` was the token refresh, not a bug | 0 / 0 | ok | ✅ |
| `/admin/crm/follow-ups` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/crm/invoices` | 200 | none | 0 / 77 | ok | ⚠️ the 77 px is an off-screen recharts tooltip wrapper (cosmetic). 🔧 "New" menu worked on hover only (fixed). 🔧 Bottom nav highlighted "Clients" here (fixed). |
| `/admin/crm/invoices/demo_inv_draft1` | 200 | none | 0 / **505 → 0** | ok | 🔧 action bar overflowed on mobile |
| `/admin/crm/invoices/demo_inv_draft1/edit` | 200 | none | 0 / **508 → fixed** | ok | 🔧 builder toolbar overflowed on mobile (fix applied, same pattern; not re-screenshotted) |
| `/admin/emails/campaigns/demo_ecmp_005` | 200 | none | 0 / 0 | ok | 🔧 added "Delete" for drafts |
| `/admin/finance` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/finance/profit-loss` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/hr` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/payroll` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/reports` | 200 | none | 0 / 0 | every section renders | ✅ |
| `/admin/system` | 200 | none | 0 / 0 | health checks render (DB 49 ms, 16/16 migrations, audit schema, storage) | ✅ |
| `/admin/users` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/users/roles` | 200 | none | 0 / 0 | ok | ✅ |
| `/admin/crm/invoices/new`, `/templates`, `/templates/[id]`, `/templates/new`, `/admin/crm/tasks`, `/admin/documents`, all `/admin/emails/**` except campaign detail, `/admin/employees/**`, all `/admin/finance/**` except overview and P&L, `/admin/help`, `/admin/hr/*` sub-pages, `/admin/interviews`, `/admin/jobs`, `/admin/jobs/[id]`, `/admin/leave`, `/admin/outsourcing`, `/admin/pages`, `/admin/pages/[id]/edit`, `/admin/profile-*`, `/admin/settings/**`, `/admin/site-editor`, `/admin/timesheets`, `/admin/timesheets/[id]` | 200 when compile-warmed by `curl` | — | — | — | ⛔ NOT TESTED in the browser. They were loaded only for compile warm-up (SSR status 200); the browser crawl was cut short by the logouts and the outage. |

---

## 3. Flows (create → edit → delete)

Scripts were written for every requested flow:
- CRM: client, contact, deal (including drag between stages), task, enquiry (convert)
- Finance: invoice (mark sent, record payment, print/PDF, edit, delete), expense, journal entry (post, void)
- Recruitment: job, candidate, interview
- HR: employee, attendance quick-mark, leave (new, approve, cancel), timesheet generate
- Email: template, group, campaign draft with a dry-run test send
- Website: page (create, publish, public view, delete)
- Access: custom role and a user created with it through the wizard
- Global: dashboard customize, quick actions, sidebar/flyouts/mobile drawer, ⌘K search, help and tour, Ask AI, logout/login

None of them ran to completion. The scratchpad holding the scripts was wiped when the session restarted, and the run was stopped to wrap up.

| Flow | Result |
|---|---|
| Client / contact / deal (drag) / task / enquiry | ⛔ NOT TESTED |
| Invoice incl. record payment and PDF | ⛔ NOT TESTED (the "New" menu and print pop-up fixes were verified separately) |
| Expense, journal entry | ⛔ NOT TESTED |
| Job, candidate, interview | ⛔ NOT TESTED |
| Employee, leave approval, attendance mark, timesheet | ⛔ NOT TESTED |
| Email template / group / campaign (test send) | ⛔ NOT TESTED. The campaign-draft Delete button is present and permission-gated (verified). |
| Page create + publish + delete | ⛔ NOT TESTED |
| User with custom role (wizard), custom role | ⛔ NOT TESTED |
| Logout / login | ✅ indirectly: repeated logins worked, and `/admin/*` redirects to `/login` when the session ends |

**QA data cleanup:** none of my flows created records, so there is nothing of mine to clean up. Records named `QA Client mxh8uh19`, `QA Enquiry Co mxh8uh19` and `QA Job mxh9bt7h` exist; they use another agent's naming scheme and were left alone.

---

## 4. Dashboard checks

| Dashboard | Result |
|---|---|
| Main dashboard | ✅ 9 widgets populated for super admin. Quick actions: New invoice, Add candidate, New job order, New deal, Add client, Add employee, Mark attendance, Record expense, New task, Email campaign. Customize mode (drag/resize/hide/reset): ⛔ NOT TESTED |
| CRM dashboard | ✅ renders, no errors |
| Finance overview | ✅ renders; the finance sub-nav links every report |
| Finance reports | P&L ✅. Balance sheet, trial balance, cash flow, VAT, AR aging, statements, ledger: ⛔ NOT TESTED in the browser |
| Reports page | ✅ Overview, Recruitment, Revenue, Financial Statements, HR & Workforce, CRM & Clients all render content. Export: ⛔ NOT TESTED |
| HR overview | ✅ |
| Analytics | ✅ |
| Audit logs | ✅ page renders. Filters, drawer, CSV export: ⛔ NOT TESTED |
| System | ✅ health checks render. The checklist was **not** ticked. |
| Users & roles pages | ✅ render |

---

## 5. Role-based UI matrix

| Role | Dashboard | Quick actions | Create/edit/delete buttons | Restricted pages |
|---|---|---|---|---|
| SUPER_ADMIN | full | all 10 | shown | — |
| VIEWER (`viewer.demo`) | shown | **none** (correct, since viewer has no `create`; before the fix all 4 "view-only" quick actions showed) | Candidates: Add 0 / Delete 0. Clients: Add 0. Deals: New 0. Jobs: Add 0 (before the fix all were visible and failed with 403) | `/admin/finance` → NoAccess ✅, `/admin/users` → NoAccess ✅ |
| MANAGER (`manager.demo`) | shown, no errors | Add candidate, New job order, New deal, Add client, New task (matches the preset: no invoice/employee/finance/emails create) | Clients: Add shown (has `clients.create`) ✅. Invoices: "New" hidden (`invoices.view` only) ✅ | — |
| RECRUITER, HR, ACCOUNTANT, sales (custom role), custom (per-user permissions) | ⛔ NOT TESTED | | | |

Static review: the sidebar, bottom nav and global search filter with `canViewPath`, and the layout shows `<NoAccess/>` for any route the role can't view, so no visible link should lead to a no-access page.

---

## 6. Bugs found and fixed (all in the working tree, not committed)

| # | Severity | Bug | Cause | Fix | File(s) |
|---|---|---|---|---|---|
| 1 | **High** | Action buttons were shown to roles without permission. Viewers and managers saw Add/Edit/Delete/Import/Publish on candidates, jobs, interviews, clients, deals, invoices and expenses, and clicking them gave a 403 toast. | Pages didn't check `can(module, action)`; only employees, pages and documents did. | Gate the buttons with `useCan()` on the right module/action. `data-tour` attributes kept. | `candidates/page.tsx`, `jobs/page.tsx`, `interviews/page.tsx`, `crm/page.tsx`, `crm/deals/page.tsx`, `crm/invoices/page.tsx`, `finance/expenses/page.tsx` |
| 2 | Medium | Dashboard quick actions and global-search "Actions" offered create shortcuts to roles that can only view (e.g. Viewer saw "Add candidate"). | Filtered only by `canViewPath`. | New `canUseQuickAction()` also requires `create` on the target module. | `src/lib/quickActions.ts`, `app/admin/page.tsx`, `components/admin/search/GlobalSearch.tsx` |
| 3 | Medium | Mobile overflow on candidate detail (header actions and tab bar 206 px too wide). | Non-wrapping flex row and fixed-width tab strip. | Wrap the header; make the tab strip scroll. | `candidates/[id]/page.tsx` |
| 4 | Medium | Mobile overflow on invoice detail (action bar ~505 px too wide) and invoice builder toolbar (~508 px). | Non-wrapping flex rows. | `flex-wrap` + gap. | `crm/invoices/[id]/page.tsx`, `crm/invoices/_components/InvoiceBuilder.tsx` |
| 5 | Medium | The Invoices "New ▾" menu only opened on mouse hover, so touch and keyboard users couldn't create invoices. | CSS `group-hover` only. | Click toggles the menu (`aria-haspopup`/`aria-expanded`); hover still works. | `crm/invoices/page.tsx` |
| 6 | Medium | Draft email campaigns couldn't be deleted from the UI, although `DELETE /api/emails/campaigns/[id]` exists for drafts. | Missing button. | "Delete" on the campaign detail page, shown for DRAFT status with `emails.delete`; confirms first. | `emails/campaigns/[id]/page.tsx` |
| 7 | Medium | Two tabs refreshing the token at once logged the user out. | The refresh lock is per tab; tokens are shared via localStorage, so the second tab's refresh used an already-rotated token. | On refresh failure, if another tab already stored a new refresh token, reuse it instead of ending the session. | `src/lib/api.ts` |
| 8 | Low | Print / "PDF" on an invoice and the payslip download did nothing when pop-ups were blocked. | `window.open` returning null was ignored. | Show a toast asking the user to allow pop-ups. | `crm/invoices/[id]/page.tsx`, `payroll/page.tsx` |
| 9 | Low | Mobile bottom nav highlighted "Clients" on Invoices, Deals, Tasks and other `/admin/crm/*` pages. | `pathname.startsWith('/admin/crm')`. | Exact matching; Clients is active only on `/admin/crm` and client detail pages. | `components/admin/AdminBottomNav.tsx` |
| 10 | Low | DataTable search kept the current page, so searching from page 3 showed "No records found". | Page not reset on search. | `handleSearch` resets to page 1. | `components/admin/DataTable.tsx` |
| 11 | Low | Global search listed Payroll twice (it is in both Finance and HR), giving a duplicate React key. | No de-dupe. | De-dupe pages by href. | `components/admin/search/GlobalSearch.tsx` |
| 12 | Low (a11y) | The modal had no dialog semantics; the close, hamburger and pagination icon buttons and the DataTable search had no accessible names. | — | `role="dialog"`, `aria-modal`, `aria-label` on each. | `Modal.tsx`, `AdminHeader.tsx`, `DataTable.tsx` |

Re-verification:
- Bugs 1/2: Viewer sees 0 Add/Delete/New buttons and no quick actions; super admin still sees all 10.
- Bugs 3/4: overflow at 390 is now 0 on candidate detail and invoice detail.
- Bug 5: the click opens the menu.
- Bug 6: the button appears on a draft.
- Bugs 7, 8, 10, 11, 12: type-checked only.
- Bug 9: on `/admin/crm/invoices` at 390, no bottom-nav item is highlighted any more (previously "Clients").

---

## 7. Backend / platform issues observed (not fixed, owned by the backend agent)

1. **High: only one staff session per user.** `auth.controller.ts` `refresh` rejects any refresh token that isn't `user.refreshToken`, and every login overwrites it. Signing in on a second device or browser (or another agent using `admin@`) logs the first session out at its next refresh, about 15 minutes later (`POST /api/auth/refresh` → 401 → redirect to `/login`). This logged out the QA crawler twice. Recommendation: per-session refresh tokens (a session table) with rotation and a short reuse grace window.
2. **High: the login page shows the super-admin credentials** ("Default credentials: admin@alkhadim.ae / Admin@123", `src/app/login/page.tsx`). Remove this before production and change the default password.
3. **Medium:** `GET /api/clients` took about 20 s under load. `GET /api/enquiries` returns every enquiry with no pagination.
4. **Low:** there is no delete endpoint or UI for enquiries, and no admin create form (enquiries come only from the public form). Employees have no delete in the UI (offboarding by design); the API supports DELETE.
5. **Platform:** the repo lives in iCloud and `fileproviderd` was at ~100% CPU syncing `.next`. Two `next dev` servers (:3100 and :3200) share the same folder. During the run the disk filled up and every route returned 500 until a restart. None of this affects production, but it made QA very slow; move the repo out of iCloud or mark `.next` as `.nosync`.

---

## 8. Remaining issues and NOT TESTED items

- All create → edit → delete flows (§3): **NOT TESTED**.
- Dashboard customize mode, reports/audit/finance exports, audit filters and drawer: **NOT TESTED**.
- Sidebar collapsed flyouts and mobile drawer, ⌘K global search, Ask AI panel, help centre and guided tour: **NOT TESTED** in the browser.
- Role matrix for RECRUITER, HR, ACCOUNTANT, sales (custom role), custom (per-user): **NOT TESTED**.
- About 60 admin routes were not crawled in the browser (see the last row of §2).
- Permission gating is still missing on less-used pages (tasks, leave, timesheets, attendance, email lists, payroll, journal, settings). The backend enforces with 403 and a toast, so it's not a security hole; it's a UX gap.
- Cosmetic: an off-screen recharts tooltip adds 77 px horizontal scroll on the Invoices list at 390.
