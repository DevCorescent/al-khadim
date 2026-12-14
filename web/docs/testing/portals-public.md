# QA: public site and company/candidate portals

Date: 10–14 Dec 2026. Environment: local `next dev` on :3100 (Next 14.2.3), `MAIL_DRY_RUN=true`, demo seed data (`web/scripts/seed-demo.ts`, demo password `Demo@2026!`).
Method: headless Chrome via Playwright (viewports 1440×900 and 390×844), curl, and direct DB checks.

The run was interrupted twice: the disk filled up (ENOSPC), and the dev server then returned 500 on every route until it was restarted, and the QA session itself restarted. Results from before the interruption that could not be re-checked are marked **NOT TESTED**. Under load, the dev server took 6–375 s for the first compile of each page, so timings are not meaningful.

## Fixes made (verified)

| # | Issue | Fix | Verified |
|---|---|---|---|
| 1 | Unknown URLs, unpublished pages and removed jobs showed Next's bare default "404: This page could not be found." page, with no navigation or branding | New `web/src/app/not-found.tsx`: branded 404 with Navbar/Footer, links to Home / Jobs / Contact, `noindex, follow` | `/does-not-exist-qa` → 404, title "Page not found \| Al Khadim", branded content. `/careers/no-such-job-qa` → 404, same page |
| 2 | The job page title and location repeated the country, e.g. "Site Supervisor (Civil) – Job in Dubai, UAE, UAE" (location "Dubai, UAE" + country "UAE") | Added `jobWhere()` in `web/src/lib/seo/staticPages.ts`. It skips the country when the location already contains it. Used in `jobSeoTitle()` and `web/src/app/careers/[id]/page.tsx` | `/careers/demo_job_001` title is now "Site Supervisor (Civil) – Job in Dubai, UAE" |

A targeted `tsc` over the touched files passed with no errors.

## Public pages (1440 / 390)

Checked for: HTTP status, horizontal overflow, console and page errors, broken images, title, H1 count, JSON-LD, and whether the analytics page-view beacon fired.

| Page | HTTP | Overflow | Errors | H1 | JSON-LD | Notes |
|---|---|---|---|---|---|---|
| `/` | 200/200 | none | none | 1 | Organization+EmploymentAgency, WebSite, FAQPage | |
| `/about` | 200/200 | none | none | 1 | BreadcrumbList | |
| `/services` | 200/200 | none | none | 1 | BreadcrumbList | |
| `/services/*` (14 service pages) | 200/200 | none | none, except below | 1 | BreadcrumbList, Service, FAQPage | |
| `/services/employee-transport` | 200/200 | none | 390: pageerror "Invalid or unexpected token" (once) | 1 | as above | probably a dev chunk under load; not reproduced at 1440 (open issue 5) |
| `/careers` | 200/200 | none | none | 1 | BreadcrumbList | |
| `/careers/demo_job_001` | 200/200 | none | none | 1 | BreadcrumbList, JobPosting (removed once expired) | deadline 11 Dec has passed, so it correctly shows "Position closed" and is `noindex` |
| `/careers/cmr0f9eba0001x6mrah17irmu` | 200/200 | none | none | 1 | BreadcrumbList, JobPosting | `index, follow` |
| `/candidates` | 200/200 | none | none | 1 | BreadcrumbList | |
| `/contact` | 200/200 | none | none | 1 | BreadcrumbList, Organization | |
| `/enquiry` | 200 / NOT TESTED | none | none | 1 | BreadcrumbList | |
| `/register` | 200/200 | none | none | 1 | BreadcrumbList | |
| `/login` | 200/200 | none | none | 1 | — | no beacon (correct for staff login) |
| `/unsubscribe?token=invalid` | 200/200 | none | none | 1 | — | |
| `/test`, `/does-not-exist-qa` | 404 | none | expected 404 resource error, plus warning (open issue 4) | 1 | — | now the branded 404 |
| `/admin` | 200 | — | — | — | — | `x-robots-tag: noindex, nofollow, noarchive` present |

Analytics: `POST /api/analytics/collect` stores page views for a normal browser user agent. A `HeadlessChrome` user agent is dropped as a bot (`src/server/analytics/ua.ts`), which is intended. The `analytics_events.created_at` column is `timestamp without time zone` and stores UTC, while the DB session timezone is Asia/Kolkata, so raw SQL date filters are 5.5 h off. This does not affect the app.

## Company portal (company.demo@example.com)

| Flow | Result |
|---|---|
| Login → `/company/dashboard` | PASS |
| Shared candidates list renders with status filters | PASS |
| Shortlist a shared profile (demo_shr_001) | PASS ("Response recorded") |
| Interview request with an invalid interviewer email is blocked | PASS |
| Request interview (demo_shr_004) | PASS (status INTERVIEW_REQUESTED) |
| Reject (demo_shr_007) | PASS |
| Submit job request | PASS ("Job request submitted — Al Khadim will review it") |
| Job request listed as "Awaiting Publish" | PASS |
| Withdraw job request | **FAIL / inconclusive**: after clicking withdraw, the toast still showed the old "submitted" text and the row stayed in the list. The DB row was gone by the next check (open issue 3) |
| Documents: upload a requested document | NOT TESTED (test selector problem, then out of time) |
| Team: invite / resend invite | NOT TESTED |
| Timesheets | NOT TESTED: the page was still on the full-page loader after 30 s, under heavy dev-server load. Not checked whether this is a real hang |
| Change password | NOT TESTED |
| Company registration / accept-invite | NOT TESTED |

## Candidate portal (candidate.demo@example.com)

| Flow | Result |
|---|---|
| Login with wrong password shows "Invalid credentials" | PASS |
| Login → `/candidate/dashboard` | PASS |
| Find jobs lists jobs (14) | PASS |
| Search: no-results state; "Senior" gives 2 results | PASS |
| Job detail renders | PASS |
| Apply to job | PASS ("Application submitted"; row created) |
| Apply button switches to "Applied" | **FAIL**: button did not change within ~4 s after success (open issue 2) |
| My Applications lists the new application | PASS |
| Shared With page | PASS |
| Profile edit, CV upload, password change, registration | NOT TESTED |

## Employee portal

NOT TESTED (no UI flows run). The API login for employee.demo@example.com works (200).

## Public forms / misc

NOT TESTED in this session: contact form submit, enquiry form submit, public CV registration submit, valid unsubscribe token, `/page-preview/*`, sitemap.xml contents, OG images, Lighthouse/performance. `robots.txt` returns 200; contents not reviewed.

## Open issues (not fixed)

1. **Single session per portal user (backend).** `client_users.refreshToken` (and the same for candidates/employees) holds one refresh token, so a new login on another device or tab logs out the earlier session once its 15-minute access token expires. This was seen during QA when another agent logged in as company.demo. The backend agent owns this.
2. **Candidate "Apply" button does not switch to "Applied"** right after a successful application (the list/query is probably not invalidated or updated). Not investigated.
3. **Company "Withdraw job request" gives unclear feedback.** The toast showed stale "submitted" text and the row did not disappear right away, although the job was deleted. Needs a manual re-check of `withdrawMutation` in `web/src/app/company/jobs/page.tsx`.
4. **404 rendering details:**
   - `/test` (caught by the `[slug]` route's `notFound()`) shows the homepage default `<title>` instead of "Page not found".
   - 404 pages emit two robots meta tags (`noindex` and `noindex, follow`).
   - The console warns "No default component was found for a parallel route": a parallel-route slot is missing `default.tsx`.
5. **Page error "Invalid or unexpected token"** once on `/services/employee-transport` at 390 px. Probably a dev-server chunk under load; re-check on a production build.
6. **Homepage industry links don't filter.** Links like `/careers?industry=Construction` go to the full list: `CareersClient` reads only `q` and `job`. Also, `/api/jobs/public` returns no industry/category objects (only IDs).
7. **Placeholder phone number.** The footer/contact shows `tel:+9714XXXXXXX` (site config content).
8. **Environment:** after the disk filled up, the dev server served 500 for every route until it was restarted with the `.next.nosync/cache` cleared.

## Cleanup

- Restored profile shares demo_shr_001 and demo_shr_004 to VIEWED and demo_shr_007 to SENT. Deleted the 15 QA-generated `profile_share_events` from 10 Dec after 07:48 UTC on these shares.
- Deleted the QA application `candidate_jobs` row `cmxha3vvo007atdgrpv28hrhr` (candidate.demo → demo_job_010).
- QA job request ("QA TEST Job Request (delete)"): already gone. No QA client users, team invites or document changes remain.
- Demo passwords unchanged: company.demo, candidate.demo and employee.demo all log in with `Demo@2026!`.
