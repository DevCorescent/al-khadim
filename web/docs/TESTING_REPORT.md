# Al Khadim platform: final testing and production-readiness report

**Date:** 14 Dec 2026
**Scope:** backend API (398 route files), admin console, company/candidate/employee portals, public website, SEO, analytics, audit logs, AI assistant and demo seed data.

Detailed reports:

| Area | Report |
|---|---|
| Backend API, RBAC, business flows | [testing/backend.md](testing/backend.md) |
| Admin console UI, dashboards, roles | [testing/admin-ui.md](testing/admin-ui.md) |
| Public website, SEO, portals | [testing/portals-public.md](testing/portals-public.md) |
| Final browser QA on the production build (all flows) | [testing/final-prod-qa.md](testing/final-prod-qa.md) |
| Deployment and go-live checklist | [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) (live version: Admin → System → Health & readiness) |

---

## 1. Summary

**Verdict: the code is ready for production.** What remains is configuration on the production server (section 6), plus three business decisions (section 4).

| Check | Result |
|---|---|
| TypeScript, full project (`tsc --noEmit`) | **PASS**: 0 errors |
| Production build (`next build`) | **PASS**: 555 routes, exit 0. First-load JS shared by all pages: 86.6 kB |
| Automated API test suite (`npm run test:api`), one full run | **PASS**: 554 tests, 552 pass, **0 fail**, 2 skipped (AI "not configured" cases, skipped because an AI key is saved) |
| Browser QA on the production build, every flow (admin create/edit/delete for ~15 modules, 6 role views, company, candidate and employee portals, public forms, multi-device sessions, rate limits, 30 pages on mobile) | **PASS** after fixes (Appendix D) |
| Backend business flows: CRM, invoicing and accounting, payroll, recruitment, HR, emails, users and roles, audit, analytics, AI | **PASS** |
| Permission matrix (all roles, portals, cross-tenant checks) | **PASS** |
| Ledger integrity after all testing | **PASS**: 0 unbalanced journal entries |
| Production speed (`next start`) | Pages served in 0.004–0.21 s; the server is ready in 0.2 s |
| Default admin password | Refused at login in production (403), with instructions to change it |

**Bugs fixed:** 29 in the first pass (section 3) plus 23 groups of fixes in the go-live hardening round (section 3a). **Open items:** section 4. **Not tested:** section 5.

**About the testing.** The first QA pass ran on an overloaded dev server. The final round ran against a production build on the same machine, where every page loaded in under a second.

---

## 2. Demo seed data

Every dashboard now has realistic data. Demo data comprises about 78,000 rows, including:

| Data | Rows |
|---|---|
| Analytics events | ~72,000 |
| Invoices | 127, with payments, credit notes and ledger entries |
| Candidates | 60 |
| Employees | 30 |
| Attendance records | 1,805 |
| Audit log entries | 360 |

There are also clients, deals, jobs, interviews, leave, payroll, expenses, email templates and campaigns, documents and portal data.

How demo rows are identified:
- Every demo row has an id starting with `demo_`.
- Every demo email address is on `example.com`, `example.org` or `example.net`.

| Command | What it does |
|---|---|
| `npm run db:seed:demo` | Loads the demo data. Safe to run again. |
| `npm run db:seed:demo:clean -- --dry-run` | Shows what would be deleted |
| `npm run db:seed:demo:clean` | Removes **all** demo data. **Run this before go-live.** |

**Demo logins.** The password for every demo account is `Demo@2026!`.

| Login | Role / portal |
|---|---|
| admin.demo@example.com | Admin |
| manager.demo@example.com | Manager |
| recruiter.demo@example.com | Recruiter |
| hr.demo@example.com | HR |
| accountant.demo@example.com | Accountant |
| viewer.demo@example.com | Viewer |
| sales.demo@example.com | Custom role "Sales Executive" |
| custom.demo@example.com | Per-user permissions |
| company.demo@example.com | Company portal (Gulf Horizon Contracting LLC) |
| candidate.demo@example.com | Candidate portal (Anjali Menon) |
| employee.demo@example.com | Employee portal (Divya Pillai) |

> The demo email campaigns are scheduled for around 19 Jan 2027. Run the clean script well before then, or they will be picked up by the scheduler if real SMTP is configured.

---

## 3. Bugs found and fixed

### Backend
| # | Severity | Bug | Fix |
|---|---|---|---|
| B1 | High | Client revenue figures were wrong: drafts counted as revenue and part-paid invoices were ignored | Totals are now calculated from invoice balances (issued invoices only) |
| B2 | High | Same bug in the Reports overview and the Revenue report | Same fix |
| B3 | High (security) | Deactivating a user, or changing their role or permissions, took up to 60 s to take effect on some pages | The caches are now shared across routes and cleared immediately |
| B4 | Low | Test cleanup helper left test invoices behind | Fixed |
| B5 | Medium | Accounting transactions failed (P2028) after several nested posts | `inTx` now passes fresh transaction options |
| B6 | Medium | Database errors that a controller didn't handle (record not found, duplicate, linked record) returned 500 | Central mapping in `src/server/http.ts`: not found → 404, duplicate → 409, linked record → 409, invalid data → 400. Messages are generic. |
| B7 | Medium | In production, error responses could leak internal details (SQL, stack) | Production 500s now return only "Internal server error" |
| B8 | Low | Deleting a user deleted their audit history | Audit rows are kept; the user reference is set to null |
| B9 | Low | "Top clients" on the invoice stats page counted draft and cancelled invoices | Now counts issued invoices only, like the rest of the page |
| B10 | Low | `PUT /leave/:id` with an invalid status returned 200 and ignored the status | Now returns 400 |

### Security and access
| # | Bug | Fix |
|---|---|---|
| S1 | **The login page showed and pre-filled the super-admin email and password** | Removed. The fields are now empty. |
| S2 | Add, Edit, Delete, Import and Publish buttons were shown to roles without permission. Clicking them returned 403. | Hidden with `useCan()` on candidates, jobs, interviews, clients, deals, invoices and expenses |
| S3 | Dashboard quick actions and global-search "Actions" offered create shortcuts to view-only roles | Now also require the `create` permission |
| S4 | A user could give others permissions they didn't have themselves | Anti-escalation check: the server returns 403 and lists the missing grants |
| S5 | Two browser tabs refreshing the token at the same time logged the user out | The second tab reuses the token the first one stored |

### Admin UI
| # | Bug | Fix |
|---|---|---|
| U1 | Candidate detail page scrolled sideways by 206 px on mobile | Fixed |
| U2 | Invoice detail and invoice builder toolbars scrolled sideways by about 505 px on mobile | They now wrap |
| U3 | The Invoices "New" menu opened only on hover (didn't work on touch or keyboard) | Opens on click |
| U4 | Draft email campaigns couldn't be deleted from the UI | Delete button added, permission-checked |
| U5 | Invoice print/PDF and payslip download failed silently when pop-ups were blocked | A message now explains why |
| U6 | The mobile bottom bar highlighted "Clients" on every CRM page | Fixed |
| U7 | Searching a table from page 3 showed "No records found" | Search returns to page 1 |
| U8 | Payroll appeared twice in global search | De-duplicated |
| U9 | Accessibility: the modal had no dialog semantics; several icon buttons had no labels | Fixed |
| U10 | Job detail page overflowed on mobile | Responsive padding, truncation and tab layout |

### Portals and public site
| # | Bug | Fix |
|---|---|---|
| P1 | Candidate "Apply" button didn't change to "Applied" after applying | It now updates at once |
| P2 | Company "Withdraw job request": the row stayed in the list | It is now removed at once |
| P3 | Homepage industry links (`/careers?industry=Construction`) didn't filter jobs | The filter now works on industry, category, title, company and location. The public jobs API returns industry and category names. The "Oil & Gas" link is fixed. |
| P4 | Unknown URLs showed Next.js's plain default 404 page | New branded 404 page with navigation, hidden from search engines. Unknown builder pages now have the title "Page not found". |
| P5 | Job page titles repeated the country ("Dubai, UAE, UAE") | Fixed |

### 3a. Go-live hardening round (after the first report)

| # | Area | Change |
|---|---|---|
| H1 | Sessions | **Multi-device login.** New `refresh_tokens` table (migration `20261214100000_refresh_tokens`): each login is its own session. Tokens are hashed, rotated on every refresh, and reuse of an old token is detected. Logout ends only that device. A password change, reset, deactivation or deletion ends all sessions. Limit of 10 sessions per account. Existing logins carry over without a forced logout. |
| H2 | Security | **The default admin password `Admin@123` is refused at login in production.** New command `npm run admin:set-password -- --email …` (hidden input, strength check, ends all sessions). In production the seed refuses to run without a strong `SEED_ADMIN_PASSWORD`. |
| H3 | Security | **Rate limits on every public form**: enquiry/contact 10 per 15 min, candidate sign-up and CV registration 10/h, CV parse 20 per 15 min, company registration 10/h, OTP and forgot-password 8 per 15 min. A 429 response carries a `Retry-After` header. Limits are shared across all routes. |
| H4 | Security | The client IP comes from `X-Forwarded-For` only when `TRUST_PROXY` is set (`TRUST_PROXY_HOPS`); otherwise from `x-real-ip`. The header can no longer be spoofed to get around limits. |
| H5 | Security | `next/image` accepts only known hosts in production (`images.unsplash.com` + `NEXT_PUBLIC_IMAGE_HOSTS` / R2 host). |
| H6 | Security | At startup the server warns about `MAIL_DRY_RUN` being on and about a missing or localhost `NEXT_PUBLIC_SITE_URL`. |
| H7 | Permissions | Action buttons are hidden by permission on tasks, leave, timesheets, attendance, payroll, journal, emails (all pages), settings, site editor, recurring invoices, unsubscribes, client, deal and candidate detail, and profile shares. Each one follows the exact permission its API checks. |
| H8 | Permissions | Recruiters got a permission error on Documents. Fixed. |
| H9 | Permissions | General settings can now be saved with `settings.edit` as well as `site_editor.edit`. |
| H10 | Money | Currency is no longer hard-coded: pages use the company currency, and new invoices and deals default to it, not USD. The finance and ledger pages keep the accounting base currency (AED). |
| H11 | Data | Server-side pagination and search on `/api/enquiries`; the employees list pages in the database. |
| H12 | Data | Enquiries and CV registrations can be deleted, with a permission check and an audit entry. A converted enquiry is protected (409). |
| H13 | Audit | A user deleted before the next audit flush could make up to 100 audit entries be lost. The entries are now kept. |
| H14 | Caches | The AI, SMTP, email theme and recruitment settings caches are shared across routes, so changes apply immediately. |
| H15 | HR | Editing an interview moved its time by the time-zone offset. Fixed. |
| H16 | HR | The "Rejected / cancelled" leave card showed only rejected requests. Fixed. |
| H17 | Exports | Client and invoice exports only included the loaded page (20 of 29). They now export everything. |
| H18 | Public site | Jobs past their deadline were still listed on /careers. They are now hidden, matching the job page and sitemap. |
| H19 | Public site | The placeholder phone `+971 4 XXX XXXX` was shown. Now nothing is shown until a real number is set; the code defaults are empty. |
| H20 | Public site | 404 pages had duplicate or wrong robots tags (a missing job showed "index"). There is now exactly one `noindex`. |
| H21 | Mobile | Invoices chart tooltip overflow and candidate dashboard overflow at 390 px. Fixed. |
| H22 | Portals | A portal could stay stuck on the loading screen if reading the saved session failed. Fixed. A server-render crash this fix introduced was caught by the production build and fixed. |
| H23 | Deploy | Dockerfile: Node 22, non-root user, health check, migration step, `NEXT_PUBLIC_SITE_URL` as a build arg, and a `.dockerignore` that keeps `.env` and local files out. New `.env.production.example`. Go-live runbook added to `PRODUCTION_READINESS.md` (section 0). |

---

## 4. Open items

**Decisions for you or HR:**

| # | Item | Action |
|---|---|---|
| D1 | **Currency is set to "INR"** in Settings → General. Pages and new invoices now follow this setting, so they currently show INR. | Set it to **AED** before go-live. |
| D2 | **Overtime rate.** The HR update changed overtime pay from 1.5× to 1.25× (UAE Labour Law, Art. 19). | HR to confirm before the first live payroll run. |
| D3 | Candidates can't withdraw an application in the portal. | Add a withdraw option if wanted. |

**Minor, not blocking go-live:**

| # | Item |
|---|---|
| M1 | An access token stays valid for up to 15 minutes after logout or revocation. This is standard JWT behaviour; the refresh is blocked at once. |
| M2 | Rate limits are kept in memory per server process. If you run several instances, the limits are per instance. |
| M3 | DataTable exports on lists other than Clients and Invoices export only the loaded page. |
| M4 | custom.demo (per-user permissions) still sees an Edit link on Automations. The server blocks the action. |
| M5 | The server logs a pg deprecation warning about overlapping queries on one client. It is harmless, but worth a look in a later release. |
| M6 | Reports were slow on the overloaded dev machine (balance sheet 25–41 s). Measure them on production hardware. |
| M7 | Some QA rows from 10 Dec are still in the dev database: a few scheduled "QA" emails, 2 employee logs and journal entries JV-2002-00001..3. They are not demo data, so the clean script won't remove them. Don't copy the dev database to production. |
| M8 | Next.js 14.2.3 logs a false parallel-route warning in development only. Upgrading Next is optional. |

---

## 5. NOT TESTED

Almost everything has now been tested on the production build. What remains:

- **Super-Admin-only screens:** creating a custom role, deleting a user, audit-log filters, drawer and CSV export, and Profile Approvals. The only Super Admin is the real admin account, which was deliberately left untouched. The APIs behind them pass in the automated suite. Check them once after go-live with the real admin login.
- **Real email delivery.** All testing ran with `MAIL_DRY_RUN=true`. After setting up SMTP in production, send one test email from Settings → Email, then try one invite and one password reset.
- **Confirming AI-proposed actions.** Excluded on purpose; read-only AI questions were tested.
- **An automated sweep** of bad ids, empty bodies and malformed JSON on every write route. A central error mapping now turns database errors into 400/404/409.
- **Lighthouse and a real-device performance audit.**

---

## 6. Go-live steps

**Environment variables** (details in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)):
1. Set `NODE_ENV=production`.
2. Set `WEB_URL` and `NEXT_PUBLIC_SITE_URL` to the real domain (for example `https://alkhadim.ae`). They are currently localhost.
3. Set `JWT_SECRET` and `JWT_REFRESH_SECRET`: different values, 32+ random characters each.
4. Set `CREDENTIALS_SECRET` (32+ characters) **before** saving SMTP or AI keys. Never change it afterwards. It is currently missing.
5. Set `ANALYTICS_SALT`.
6. **Do not set `MAIL_DRY_RUN`** in production, or no email will be sent.
7. R2 storage variables (recommended). Otherwise `uploads/` must be on a persistent, backed-up disk.

**Database:**
8. `npx prisma migrate deploy` (applies 4 new migrations: performance indexes, audit logs, SEO/analytics, refresh tokens).
9. `npm run db:seed:demo:clean`: removes all demo data.

**In the app:**
10. **Change the `admin@alkhadim.ae` password**: `npm run admin:set-password -- --email admin@alkhadim.ae`. Production refuses the default password at login.
11. Settings → General: currency → **AED**, business phone and address. Also set the phone in Site editor → Footer and Navbar.
12. Settings → SEO:
    - site name, default description and OG image;
    - Google Analytics ID and Search Console verification code.
13. Settings → Email: SMTP. Then send one test email. Check SPF, DKIM and DMARC for the sending domain.
14. Admin → System → Health & readiness:
    - clear the 3 failures and 7 warnings;
    - tick the manual checklist items.
15. After DNS is live, submit `https://<domain>/sitemap.xml` in Google Search Console.

**Deploy:**
16. Build with `NEXT_PUBLIC_SITE_URL=https://<domain> npm run build` (or the Dockerfile), and run it behind nginx or Cloudflare with HTTPS. Set `TRUST_PROXY=true` only if the proxy overwrites `X-Forwarded-For`.
17. Run the short checks in §5 with the real admin login.
18. Back up the database daily.
