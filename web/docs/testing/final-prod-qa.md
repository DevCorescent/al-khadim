# Final production QA (browser-driven)

- **Date:** 2026-12-14
- **Target:** production build (`next start`) at http://localhost:3300 with `MAIL_DRY_RUN=true`.
- **Tooling:** playwright-core with system Chrome, at viewports 1440x900 and 390x844.
- **Accounts:** the demo accounts (`*.demo`, password `Demo@2026!`). Every record created during QA was prefixed "QA " and deleted at the end.
- **Scripts, results and screenshots:** `/private/tmp/claude-501/s/214031285019/scratchpad/qa-final/` (results.jsonl, shots/).

**The code fixes below are NOT in the running build.** Rebuild and restart :3300 to pick them up. The changed files are listed at the end.

## Summary

| Section | Result |
|---|---|
| A. Admin CRUD | PASS overall. 3 bugs found and fixed (interview time shift, leave KPI filter, export of the loaded page only). Super-Admin-only items not tested. |
| B. Role views | Sidebars are correct for every role. 4 permission bugs found and fixed (a 403 toast, plus buttons shown without permission). |
| C. Company portal | PASS |
| D. Candidate portal | PASS. Product gap: an application cannot be withdrawn or removed in the UI. |
| E. Employee portal | PASS |
| F. Public site | PASS. 1 bug fixed (no delete for CV registrations). Note on the sitemap URL. |
| G. Multi-session | PASS |
| H. Rate limits | PASS |
| M. Mobile 390px | 30 pages PASS. 1 overflow bug fixed (candidate dashboard). |

## A. Admin console (admin.demo)

| Flow | Result | Evidence |
|---|---|---|
| Client create / edit / delete | PASS | Toast "Client added"; edited name and city listed; gone after delete |
| Deal create / edit / delete | PASS | Card on board; title and value updated; redirected after delete |
| Deal drag Lead → Qualified (board) | PASS | In Qualified after drop and after reload |
| Task create / edit / delete | PASS | Drawer create, edit listed, confirm delete |
| Invoice create (builder, SENT) and edit | PASS | 0020/12/26-27; qty 2→3 gives subtotal 1500, total 1575 (5% VAT) |
| Invoice part payment 500 | PASS | amountPaid 500, balance 1075, status PARTIALLY_PAID |
| Invoice print preview / PDF / XLSX | PASS | Print window rendered; PDF (`%PDF`, 524 KB); XLSX (`PK`) |
| Invoice delete while paid → blocked; remove payment → delete | PASS | 409, then 404 after delete |
| Expense create / edit / delete | PASS | EXP-2026-0120, 321 → 432, then 404 |
| Job create / edit / visible on /careers / delete | PASS | Delete returns a friendly 409 while an application exists |
| Candidate create (with CV) / quick edit / delete | PASS | |
| Interview create / delete | PASS | |
| Interview edit | **FAIL → fixed (BUG-1)** | Re-saving moved the time by the UTC offset (05:00Z → 23:30Z the day before) |
| Employee create / edit | PASS | No delete by design (Offboard); API DELETE returns 409 |
| Leave policy (3 months of service) | PASS | 422 "Needs 3 months of service" |
| Leave create / approve / cancel / delete | PASS | |
| Leave KPI "Rejected / cancelled" | **FAIL → fixed (BUG-2)** | The card counted cancelled requests, but clicking it filtered REJECTED only |
| Attendance mark (in/out) | PASS | Values persist after reload |
| Email template create / edit / delete | PASS | |
| Page create → publish → public view → delete | PASS | Anonymous 404 → 200 → 404 |
| Enquiry status edit + the new Delete | PASS | |
| User wizard with custom role "Sales Executive", edit, disable | PASS | Admin cannot delete users (403, by design) |
| Dashboard customise: drag / hide / persist / reset | PASS | |
| Reports export CSV / XLSX / PDF | PASS | |
| Clients list CSV | **FAIL → fixed (BUG-3)** | Exported 20 of 29 rows (the loaded page only) |
| ⌘K global search | PASS | |
| Help centre + welcome tour | PASS | Tour step 1 of 8 shown |
| Ask AI (read-only question) | PASS | "15 open jobs", answered from KPIs. No action was confirmed. |
| Custom role create, user delete, audit logs (filters, drawer, CSV), Profile Approvals | NOT TESTED | All Super-Admin-only. The only Super Admin is the real admin account, which was off-limits. Promoting a QA user via SQL was refused by policy and not attempted again. |

## B. Role views

| Role | Result | Notes |
|---|---|---|
| recruiter.demo | Sidebar PASS; **BUG-4 fixed** | 15 links. /admin/documents fired GET /api/employees → 403 toast on load |
| hr.demo | PASS | 15 links, HR actions permitted, no 403s |
| accountant.demo | Sidebar PASS; **BUG-5 fixed** | Recurring invoices showed Delete, Run now, Edit and Pause with no permission check |
| sales.demo (custom role) | PASS | New Deal, Add Client, Import, Convert and New invoice all permitted |
| custom.demo (per-user perms) | Sidebar PASS; **BUG-6 fixed** | Unsubscribes Add / Import / Remove shown without emails.edit / emails.delete |
| viewer.demo | PASS | 13 links, no Add/New buttons on lists |
| view-only roles on detail pages | **FAIL → fixed (BUG-7)** | Client, Deal and Candidate detail pages, Tasks panel and Bulk Share showed edit/delete actions to roles without the permission |

Minor issue, not fixed: custom.demo still sees the Edit link on Automations.

## C. Company portal (company.demo)

| Flow | Result |
|---|---|
| Upload a file to a requested document | PASS. demo_cdr_006 was restored afterwards and the file removed. |
| Invite teammate → accept-invite (link taken from the dry-run email) | PASS |
| Accept-invite link is single-use | PASS |
| Remove teammate | PASS |
| Timesheets page | PASS |
| Password change → temp → back to Demo@2026!, then a fresh login | PASS |
| New company registration (OTP) → admin deletes it | PASS |

## D. Candidate portal (candidate.demo)

| Flow | Result |
|---|---|
| Profile edit + CV upload → sent for approval, then withdrawn | PASS. The demo pending change demo_pchg_001 was restored to PENDING. |
| Password round-trip + fresh login | PASS |
| New candidate registration (OTP) | PASS |
| Apply → "Applied" (and after reload); listed in My Applications | PASS |
| Remove the application | **NOT POSSIBLE IN UI.** No Withdraw for the candidate and no remove action for staff. It was removed via SQL. This is a product gap, not fixed. |

## E. Employee portal (employee.demo)

| Flow | Result |
|---|---|
| Login | PASS |
| Dashboard, payslips, leave, timesheets, attendance, documents and profile pages | PASS |
| Leave request + cancel | PASS |
| Password round-trip + fresh login | PASS |

## F. Public site

| Flow | Result |
|---|---|
| Contact, enquiry and CV registration forms | PASS (201). Records were deleted afterwards. |
| CV registrations: delete | **BUG-8 fixed.** There was no delete button, so they were rejected in the UI and deleted via the API. |
| Unsubscribe with an invalid token | PASS (friendly page, no suppression created) |
| /og | PASS (PNG, 68 KB) |
| 404 page; unknown job id → 404 | PASS |
| /careers?industry=Construction | PASS (matches the DB) |
| robots.txt / sitemap.xml | Sane, but the URLs use `http://localhost:3000`. Set `NEXT_PUBLIC_SITE_URL` at build time (env.ts already warns about this). |

Observation: the sitemap excludes jobs past their deadline, but /careers still lists them (e.g. demo_job_001 and demo_job_017).

## G. Multi-session (manager.demo)

| Check | Result |
|---|---|
| Two contexts get distinct refresh tokens; both refresh independently | PASS |
| Logout in A leaves B working | PASS |
| A's rotated token cannot be reused (401); B is unaffected | PASS |
| Reuse of a rotated token revokes that session family | PASS (triggered by accident by the harness) |

## H. Rate limits

| Check | Result |
|---|---|
| Public enquiry returns 429 after 10 per 15 min, with a friendly UI toast and no row created | PASS. Note: the limiter counts requests before validation. The 429 has no `Retry-After` header; the value is only in the body (`retryAfter`). |
| Login budget | Respected: about 12 staff logins in total |

## M. Mobile (390x844)

30 pages across the admin, company, candidate and employee portals and the public site were checked: no horizontal overflow and no page errors.
- **BUG-9 fixed:** the candidate dashboard was 446px wide on a 390px screen. After the fix it is 390px (verified with an injected class).

## Bugs found and fixed

| # | Bug | Files |
|---|---|---|
| BUG-1 | Editing an interview shifted its time by the UTC offset: the form was prefilled with the UTC value and submitted as local time | `src/app/admin/interviews/page.tsx` |
| BUG-2 | The "Rejected / cancelled" leave KPI filtered REJECTED only. Now filters `REJECTED,CANCELLED`, and the API accepts comma-separated statuses. | `src/app/admin/leave/page.tsx`, `src/server/hr/leave.ts` |
| BUG-3 | List CSV/XLSX export only exported the loaded page. ExportMenu gained `fetchAll`, used by Clients and Invoices. | `src/components/admin/ExportMenu.tsx`, `src/app/admin/crm/page.tsx`, `src/app/admin/crm/invoices/page.tsx` |
| BUG-4 | Recruiter got a 403 toast on Documents (employees query ran without permission) | `src/app/admin/documents/page.tsx` |
| BUG-5 | Recurring-invoice actions had no permission gating | `src/app/admin/finance/recurring/page.tsx` |
| BUG-6 | Unsubscribes Add / Import / Remove had no permission gating | `src/app/admin/emails/suppressions/page.tsx` |
| BUG-7 | Edit, delete and share actions shown to view-only roles | `src/app/admin/crm/clients/[id]/page.tsx`, `src/app/admin/crm/deals/[id]/page.tsx`, `src/components/admin/crm/TasksPanel.tsx`, `src/app/admin/candidates/[id]/page.tsx`, `src/app/admin/candidates/page.tsx`, `src/app/admin/profile-shares/page.tsx` |
| BUG-8 | No way to delete CV registrations in the UI. Added a "Delete registration" button for non-approved registrations (candidates.delete). | `src/app/admin/candidates/registrations/page.tsx` |
| BUG-9 | Candidate dashboard overflowed horizontally on mobile | `src/app/candidate/dashboard/page.tsx` |

All 18 changed files pass `tsc --noEmit` (scratchpad tsconfig, 0 errors). They are not in the running build, so the fixes were verified in the browser only where noted. **Rebuild needed.**

## Not tested / why

- **Custom role creation, user delete, audit logs (filters, drawer, CSV export) and Profile Approvals:** Super Admin only. The only Super Admin is the real admin account, which was off-limits.
- **SMTP test, real email sending and Settings changes:** excluded by the rules.
- **Confirming AI actions:** excluded by the rules.
- **DataTable-based list exports** (other than Clients and Invoices) still export the loaded page only. Not changed.

## Cleanup verification (DB)

- All QA rows were deleted, checked by a text scan of every table for "QA" and "qa.":
  - clients, contacts, deals, tasks, invoices (and their journal entries, voided then removed), expenses, jobs, candidates, applications, interviews
  - employee and attendance, leave, email template, page, user, company and company users, registrations, enquiries
  - OTPs, refresh tokens, the AI conversation, scheduled emails and employee logs from this session
- **Remaining matches are not from this session.** They are left over from an earlier test run on 2026-12-10:
  - scheduled_emails "QA …" rows
  - 2 employee_logs on demo_emp_020
  - journal entries JV-2002-00001..3 "Payroll Feb 2002 — Test Employee1"
- **Unbalanced journal entries:** none (0 rows).
- **Demo data restored:**
  - demo_cdr_006 and demo_pchg_001 are identical to their snapshots.
  - candidate.demo, company.demo and employee.demo all log in with `Demo@2026!`.
  - No other demo account passwords were touched.
- **Upload files:** the files I uploaded were removed. `uploads/documents` still holds 8 PDFs that no table references. They predate this session (2026-12-10, plus 4 from 12:26–12:30 on 2026-12-14 before QA began) and were left in place.
- **Left in place:**
  - Invoice number 0020/12/26-27 and receipt RCPT-2026-0104 were consumed. Numbering is max-based, so they will be reused.
  - The audit_logs and analytics events from QA activity remain as the audit trail.

## Other observations

- The server logs "pg: Calling client.query() when the client is already executing a query is deprecated". The pg client is used concurrently somewhere.
- The TaskDrawer refetches a task after deleting it, which gives a harmless 404.
- Icon-only buttons on client cards have no aria-labels.
- Interview GET-by-id returns 405 (there is no single-item route).
