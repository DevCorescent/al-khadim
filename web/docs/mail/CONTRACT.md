# Mail (Professional inbox): shared contract

This is the source of truth for the backend agent (src/server/mail/**, src/app/api/mail/**, prisma) and the frontend agent (src/app/mail/**, src/components/mail/**, header/sidebar). If you need to change the contract, update this file and mention it in your report.

## Product

- Each **staff user** can connect one or more of their own professional mailboxes (IMAP + SMTP) and use them in a full-screen mail app at **`/mail`**. The app opens in its own window via `window.open('/mail', 'ak-mail')`; it also works in a normal tab.
- **Mailboxes are private** to the user who connected them. No other user, including Super Admin, can read their messages through the API. Admins see only account metadata: count and provider per user, never content.
- **Permission module:** `mailbox` with actions `view` (use the mail app) and `connect` (add accounts). It goes in `src/lib/permissionMatrix.ts`, and every role preset gets both by default.
- **Portals:** not in scope. This is for staff only.

## Data model (Prisma, new migration)

- **`MailAccount`**:
  - Identity: id, userId (FK User, cascade), email, displayName, color (hex, chosen from a palette), provider (key from presets), authType (`password` | `oauth_google` | `oauth_microsoft`).
  - Servers: imapHost, imapPort, imapSecure, smtpHost, smtpPort, smtpSecure (`ssl` | `starttls`), username.
  - Credentials: secretSealed (password or OAuth refresh token, sealed with `src/server/utils/secretBox.ts`), accessTokenSealed?, accessTokenExpiresAt?
  - Sending: signatureHtml?, isDefault.
  - Sync state: syncState (json: per-folder uidValidity/uidNext/highestModseq), status (`active` | `error` | `paused`), lastError?, lastSyncAt?
  - createdAt, updatedAt.
- **`MailFolder`**:
  - Identity: id, accountId, path, name, specialUse (`inbox` | `sent` | `drafts` | `trash` | `junk` | `archive` | `all` | `flagged` | null).
  - Counts and sync: unreadCount, totalCount, uidValidity, uidNext, lastSyncedAt.
- **`MailMessage`**:
  - Identity: id, accountId, folderId, uid, messageId (header), threadId (computed from References / In-Reply-To / subject+participants).
  - Addressing: subject, fromName, fromEmail, to (json `[{name,email}]`), cc (json), bcc (json), replyTo (json).
  - Content: date, snippet (≤200 chars), hasAttachments, attachments (json: `[{id, filename, contentType, size, cid?, inline}]`), bodyHtml?, bodyText? (cached on first open; bodyHtml is stored sanitized).
  - Flags: seen, flagged, answered, draft.
  - Local state: category (`primary` | `updates` | `promotions` | `social` | `notifications`), priority (`high` | `normal` | `low`, from AI or heuristics), labels (string[], local), snoozedUntil?, pinned, listUnsubscribe?
  - aiSummary? (cached), createdAt.
  - Indexes: unique (folderId, uid); (accountId, date desc); threadId; fromEmail.
- **`MailOutbox`** (undo-send and schedule-send queue): id, accountId, userId, payload (json: the compose body), sendAt, status (`queued` | `sending` | `sent` | `failed` | `cancelled`), error?, createdAt.
- **`MailLabel`** (optional, user-defined labels): id, userId, name, color.
- Exclude every Mail* model from field-level audit diffs (bodies and secrets). Account connect/disconnect and sends are audited at the request level only, with no bodies.

## Provider presets and auto-detection

`GET /api/mail/providers` returns `[{ key, name, logo (lucide icon name or /mail/providers/*.svg), imap:{host,port,secure}, smtp:{host,port,secure}, auth: ['password'] | ['oauth_google'] | ['oauth_microsoft','password'], help: { steps: string[], appPasswordUrl?: string, notes?: string } }]`.

The presets cover:
- Google Workspace / Gmail: OAuth, or an app password with 2-Step Verification.
- Microsoft 365 / Outlook.com: OAuth required. Basic auth for IMAP is disabled by Microsoft.
- Zoho Mail, with regions .com / .eu / .in.
- Titan, which is used by Hostinger and GoDaddy.
- GoDaddy Professional Email (secureserver).
- Hostinger.
- Namecheap Private Email.
- Yahoo, iCloud, AOL, FastMail, Yandex, Rackspace.
- cPanel / generic hosting (mail.<domain>).
- Custom (manual).

`POST /api/mail/detect { email }` → `{ provider: key | null, confidence, settings: {imap, smtp}, auth }`:
1. It first matches the email domain (gmail.com, outlook.com, …).
2. If there's no match, it looks up MX records (`dns.promises.resolveMx`) and maps them: `*.google.com` / `googlemail` → Google; `*.protection.outlook.com` → Microsoft; `mx*.zoho.*` → Zoho; `*.titan.email` → Titan; `*.secureserver.net` → GoDaddy; `*.hostinger.*` → Hostinger; `privateemail.com` → Namecheap.
3. Otherwise it falls back to the generic `mail.<domain>`.

## OAuth (Google and Microsoft)

- **Client config:** Super Admin enters the client ID and secret in **Admin → Settings → Mail integrations**, `GET/PUT /api/mail/settings` (SUPER_ADMIN only). They are stored sealed in SiteConfig `mail`.
- **Redirect URIs:** `${WEB_URL}/api/mail/oauth/google/callback` and `${WEB_URL}/api/mail/oauth/microsoft/callback`. The settings page shows them, with copy buttons.
- **Start:** `GET /api/mail/oauth/:provider/start?email=…` (staff auth via a short-lived signed `state`; the frontend fetches the start URL with its bearer token, then redirects) → 302 to the consent page.
- **Scopes:**
  - Google: `https://mail.google.com/`, openid, email.
  - Microsoft: `offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send openid email`.
- **Callback:** creates or updates the MailAccount and redirects to `/mail?connected=<accountId>`. On error: `/mail?connectError=<msg>`.
- **IMAP/SMTP use XOAUTH2.** The access token is refreshed automatically.
- **If OAuth is not configured,** the connect wizard offers the app-password route (Google) and explains that Microsoft needs the admin to configure OAuth.

## REST API (all under `/api/mail`, staff auth + `mailbox:view`, scoped to the caller's own accounts)

### Accounts
- `GET /accounts` → `[{ id, email, displayName, color, provider, authType, status, lastError, lastSyncAt, isDefault, unread }]`
- `POST /accounts/test { email, username?, password, imap, smtp }` → `{ ok, imap: {ok, error?}, smtp: {ok, error?} }`. This checks the login only and sends nothing.
- `POST /accounts { email, displayName, color?, provider, username?, password, imap, smtp, signatureHtml? }` (`mailbox:connect`). It tests first, then creates the account and starts the initial sync.
- `PUT /accounts/:id { displayName?, color?, signatureHtml?, isDefault?, password?, imap?, smtp?, status? }`
- `DELETE /accounts/:id`: disconnects and deletes the cached messages.
- `POST /accounts/:id/sync`: triggers a sync now and returns `{ queued: true }`.

### Folders
- `GET /folders?accountId=` → `[{ id, accountId, path, name, specialUse, unreadCount, totalCount }]`
- Unified virtual folders are handled through message queries, not folder ids.

### Messages
- `GET /messages`:
  - Query parameters:
    - `view`: `inbox` | `unread` | `starred` | `snoozed` | `sent` | `drafts` | `archive` | `trash` | `spam` | `folder`
    - `accountId` (optional; omit for unified), `folderId` (when `view=folder`)
    - `category`: `primary` | `updates` | `promotions` | `social` | `notifications`
    - `label`, `q`, `from`, `hasAttachments`, `after`, `before`
    - `cursor`, `limit` (default 50)
    - `threaded=1`
  - Returns `{ items: [MessageListItem], nextCursor }`.
  - `MessageListItem` = `{ id, accountId, threadId, threadCount, subject, fromName, fromEmail, to, date, snippet, seen, flagged, answered, hasAttachments, category, priority, labels, pinned, snoozedUntil }`
- `GET /messages/:id` → full message: `bodyHtml` (sanitized; remote images rewritten to `data-src` unless `?images=1`), `bodyText`, `attachments`, `headers` (subset), `thread: [MessageListItem]`, `crm: { client?, contact?, candidate? }` (matched by sender email). It also marks the message as seen unless `?peek=1`.
- `GET /messages/:id/attachments/:attId` streams the attachment, with Content-Disposition.
- `POST /messages/actions { ids: string[], action, value? }`:
  - `action` is one of: `read`, `unread`, `star`, `unstar`, `archive`, `trash`, `delete` (permanent, from trash), `spam`, `notspam`, `move` (`value` = folderId), `label`/`unlabel` (`value` = name), `snooze` (`value` = ISO date) / `unsnooze`, `pin` / `unpin`, `category` (`value` = category).
  - IMAP flags and moves are mirrored to the server; labels, snooze, pin and category are local.
- `GET /counts` → `{ total: { unread }, accounts: { [id]: { unread, inbox } }, categories: { primary, updates, … }, snoozed, drafts }`. This drives the badges and the header icon.

### Compose and send
- `POST /send` (multipart or JSON):
  - Fields: `{ accountId, to, cc, bcc, subject, html, text?, inReplyTo?, references?, attachments (uploaded ids), sendAt? (ISO, schedule), undoSeconds? (0–30, default 10), draftId? }`
  - Returns `{ outboxId, sendAt }`.
  - The worker sends it via SMTP at `sendAt` and appends it to Sent (skipped for Gmail).
- `POST /send/:outboxId/cancel`: undo or cancel a scheduled send. It returns 409 if the message has already been sent.
- `GET /outbox`: lists queued and scheduled sends.
- `POST /drafts` / `PUT /drafts/:id` / `DELETE /drafts/:id`: saved to the server's Drafts folder via IMAP APPEND, with a local mirror.
- `POST /uploads`: uploads an attachment (max 25 MB each, 35 MB in total) → `{ id, filename, size, contentType }`.
- `GET /contacts?q=`: autocomplete from mail history plus CRM contacts, clients and candidates → `[{ name, email, source }]`.

### Notifications
- `GET /notifications?since=ISO` → `{ items: [{ id, accountId, fromName, subject, snippet, date }], counts }`. These are new inbox messages since the given time. The header polls this every 30 s.

### AI (uses `src/server/utils/aiClient.ts`; never sends anything on its own)
- `POST /ai/summarize { messageId | threadId }` → `{ summary, keyPoints: string[], actionItems: string[] }` (cached on the message)
- `POST /ai/replies { messageId }` → `{ replies: [{ label, text }] }` (3 short smart replies)
- `POST /ai/compose { prompt, tone?, replyToMessageId?, language? }` → `{ subject?, html }`
- `POST /ai/rewrite { html, mode: 'formal' | 'friendly' | 'shorter' | 'longer' | 'grammar' | 'translate', language? }` → `{ html }`
- `POST /ai/triage { ids }` → `{ items: [{ id, priority, category, reason }] }`
- `POST /ai/extract-task { messageId }` → `{ title, dueDate?, notes }`. The frontend then creates a CRM task via the existing tasks API if the user confirms.
- If AI is not configured, these return 503 `{ error: 'AI is not configured' }` and the UI hides or disables the AI buttons.

### Admin settings
- `GET/PUT /api/mail/settings` (SUPER_ADMIN): `{ google: {clientId, clientSecretSet}, microsoft: {clientId, clientSecretSet, tenant}, syncIntervalSec, initialSyncDays, maxAttachmentMb }`

## Sync worker

- It is started from `src/instrumentation.ts`, like the email scheduler.
- **Polling:** each active account every `syncIntervalSec` (default 90 s), with at most 3 concurrent IMAP connections in total. Connections are closed after use.
- **Initial sync:** INBOX for the last `initialSyncDays` (default 30, at most 2,000 messages), plus Sent, Drafts, Junk, Trash and Archive (last 200 each).
- **Incremental sync:** new UIDs above uidNext, plus flag changes for recent messages (CONDSTORE when available). A uidValidity change triggers a resync of that folder.
- **Category:** heuristics at ingest:
  - List-Unsubscribe, Precedence: bulk, or a known marketing sender → promotions;
  - noreply/notifications/alerts senders → notifications;
  - social domains (linkedin, facebook, x, instagram) → social;
  - receipts/invoices/order/shipping → updates;
  - everything else → primary.
- **Outbox:** queued items with `sendAt <= now` are processed every 5 s.
- **Errors:** an auth error sets `status='error'` with a friendly `lastError`, and that account is skipped until the user updates its credentials.
- **`MAIL_DRY_RUN=true`:** SMTP sending is replaced by the JSON transport (logged only) and the message is marked sent. IMAP APPEND to Sent is skipped.

## Frontend

**App shell (`src/app/mail/layout.tsx` + `page.tsx`):**
- Full-screen and standalone: no admin sidebar, its own compact top bar, staff auth required (reuse the admin auth store).
- On theme: Navy #102638, Gold #C3A16A, Ivory #F7F5F0, white surfaces.
- Three panes on desktop:
  1. **Left rail:** the Compose button; unified Inbox / Unread / Starred / Snoozed / Sent / Drafts / Scheduled / Archive / Spam / Trash; then each account as a coloured section with its folders; labels.
  2. **Message list:** category tabs on Inbox (Primary · Updates · Promotions · Social · Notifications); the account colour dot on each row in the unified view; density toggle.
  3. **Reading pane:** right or bottom, as the user prefers.
- **Tablet:** two panes. **Mobile:** one pane with back navigation.

**Connect wizard:**
1. Enter your email.
2. The provider is auto-detected, with its logo and a "Change" option.
3. Either "Sign in with Google/Microsoft" (OAuth), or the app password with numbered, provider-specific steps and a direct link.
4. Advanced server settings are prefilled and collapsed.
5. Test the connection (live IMAP/SMTP checks).
6. Name, colour and signature.
7. Done; the initial sync shows its progress.

**Features:**
- **Compose:** a floating window, expandable to full screen.
  - To/Cc/Bcc chips with contact autocomplete; the From account picker; signature; rich text; attachments with drag and drop.
  - Schedule send; undo toast; draft autosave.
  - AI: write, rewrite, change tone, translate, smart replies.
- **Reading pane:**
  - A thread view showing the full conversation.
  - The sanitized body rendered in a sandboxed iframe, with a "Show images" bar.
  - Attachments with preview and download.
  - CRM match chip (client / candidate).
  - AI summary card; "Create task" from the email.
  - Reply, Reply all, Forward.
- **List:** multi-select, bulk actions, infinite scroll, search with filters (from, has attachment, date, account), pull to refresh.
- **Keyboard shortcuts:** j/k, e (archive), # (trash), r/a/f, c (compose), / (search), s (star), u (unread), ? (shortcut help).
- **Notifications:** the header polls `/api/mail/notifications`, shows a toast with sender and subject, and shows a browser Notification if permission is granted. The unread badge also appears in the document title of the mail window.

**Admin header:** a Mail icon with an unread badge, a dropdown of the latest 5 unread messages, "Open Mail" (new window) and "Connect an account" if there are none.

**Admin sidebar:** a "Mail" entry with an unread badge that opens `/mail` in a new window. It also goes in the mobile bottom nav "More" menu if there is one.

## Backend implementation notes (additions and clarifications)

These are additive. Nothing above was removed.

- **Extra model `MailUpload`** (`mail_uploads`): compose attachments uploaded through `POST /uploads`, stored under `uploads/mail/<userId>/` (they are not served by the public `/uploads/*` route). Unsent uploads are removed after 24 h. `MailFolder` also has `delimiter`. `MailMessage` also has `inReplyTo`, `references`, `size` and `bodyFetchedAt`. `aiSummary` is JSON (`{summary, keyPoints, actionItems}`). `MailOutbox` also has `attempts`, `sentAt` and `updatedAt`.
- **Provider keys:** `google`, `microsoft`, `zoho`, `zoho_eu`, `zoho_in`, `titan`, `godaddy`, `hostinger`, `namecheap`, `yahoo`, `icloud`, `aol`, `fastmail`, `yandex`, `rackspace`, `cpanel`, `custom`. `demo` is reserved for seeded demo accounts and cannot be created through the API.
  - `google.auth` is `['oauth_google', 'password']`; `microsoft.auth` is `['oauth_microsoft']`.
  - Each `GET /providers` entry also has `oauthConfigured: boolean`.
- **`POST /detect`** also returns `source` (`domain` | `mx` | `fallback`), `name`, `logo`, `help` and `oauthConfigured: {google, microsoft}`. `confidence` is `high` | `low`. On the fallback, `provider` is `null` and the settings are `mail.<domain>`.
- **Account JSON** (`GET /accounts`, `POST`, `PUT`) also includes `username`, `imap {host,port,secure:boolean}`, `smtp {host,port,secure:'ssl'|'starttls'}`, `signatureHtml` and `createdAt`. It never includes the secret.
- **`POST /accounts/test`** needs `mailbox:connect`. It accepts `accountId` without a password to re-test the stored credentials. Hosts that resolve to private or loopback addresses are refused with `"This server address is not allowed."` (SSRF guard).
- **`POST /accounts`** returns `400 { error, test }` when the live test fails, and `409` if the mailbox is already connected. `PUT` re-tests when `password`, `imap`, `smtp` or `username` change. `status` can only be set to `active` or `paused`.
- **Folders:** `unreadCount` and `totalCount` are computed from the cached messages. The order is inbox, drafts, sent, archive, junk, trash, then custom folders.
- **Labels (extra):** `GET /labels`, `POST /labels {name, color?}` and `DELETE /labels/:id` (removes the label from the user's messages). The `label` action auto-creates the label.
- **`GET /messages`:**
  - Extra views: `all` (everything except trash and spam).
  - Each item also has `folderId` and `draft`. `threadCount` counts the thread's messages across the user's accounts, excluding trash and spam.
  - `threaded=1` returns one row per thread: its newest message that matches the filter.
  - `nextCursor` is opaque. `limit` is capped at 200.
- **`GET /messages/:id`:** returns the list item fields plus:
  - `folder {id,name,specialUse}`, `cc`, `bcc`, `replyTo`, `messageId`, `inReplyTo`, `references` and `listUnsubscribe`.
  - `bodyError` (set when the body could not be fetched from the server), `remoteImages` (boolean: the body has blocked remote content) and `imagesShown`.
  - `aiSummary` and `account {id,email,displayName,color}`.
  - Blocked images keep `src=""` and carry the original URL in `data-src`. Remote CSS `url(...)` values are emptied too. Inline `cid:` images are embedded as `data:` URIs.
  - `crm` contains `client`/`contact` only when the user has `clients:view`, and `candidate` only with `candidates:view`.
- **Attachments:** `?inline=1` serves images, PDFs and plain text inline. Everything else is downloaded. A draft's or local Sent copy's attachments have ids `upload:<MailUpload id>`. Pass the part after `upload:` back in `attachments` when re-sending a draft.
- **Actions:**
  - Also `priority` (`value` = high | normal | low).
  - `delete` only works on messages in Trash, Spam or Drafts; anything else returns 400.
  - `archive` uses the Archive folder, or the All Mail folder when there is no Archive folder.
  - It returns `{ ok, updated }`. Moves are applied locally at once, and the server UID arrives with the next sync.
- **`GET /counts`:**
  - Also has `scheduled`: queued outbox items.
  - `accounts[id].unread` is unread in the account's inbox; `accounts[id].inbox` is the total number of messages in the inbox. Snoozed messages are excluded from both.
  - `categories` are unread inbox counts.
- **`GET /notifications`** also returns `serverTime`; use it as the next `since`. `since` is clamped to the last 24 h. Items also carry `fromEmail` and `category`.
- **`POST /send`:**
  - `to`, `cc` and `bcc` accept `"Name <a@b>"` strings (comma-separated) or `[{name,email}]`. `attachments` is a list of upload ids.
  - It returns 201.
  - It returns 400 if the account `status` is `error`. The user must reconnect it first.
  - A `sendAt` in the past sends now. At most 100 recipients.
- **`POST /send/:id/cancel`** returns `{ ok, status: 'cancelled', accountId, payload }` so the composer can reopen it. It returns 409 `{ error, status }` once the message is sending or sent.
- **`GET /outbox`** lists queued, sending and recently failed items: `[{ id, accountId, status, sendAt, scheduled, error, to, cc, bcc, subject, snippet, html, attachments, inReplyTo, references, createdAt }]`.
- **Drafts:** `POST /drafts` takes the same fields as `/send` plus `accountId`, and returns `{ id, accountId, messageId }`. `PUT /drafts/:id` replaces the draft and returns a new `id`, because the server UID changes. Drafts appear under `view=drafts`.
- **`POST /uploads`:** multipart field `file`. One file returns an object, several return an array. Executable types (.exe, .bat, .js, …) are refused. The per-file limit is `maxAttachmentMb` (≤ 25).
- **`GET /contacts`** sources are `mail`, `contact` (CRM client contact), `client` and `candidate`. CRM sources need the matching view permission. It returns up to 15 entries.
- **AI:** `POST /ai/summarize` accepts `refresh: true` to bypass the cache. `/ai/triage` also saves the returned priority and category on the messages. It takes at most 25 ids. AI calls are rate-limited (200 per hour per IP).
- **Settings:**
  - `GET/PUT /settings` also return `redirectUris {google, microsoft}` and `oauthConfigured {google, microsoft}`.
  - `PUT` merges: a blank `clientSecret` keeps the stored one, and `null` clears it.
  - Limits: `syncIntervalSec` 30–3600, `initialSyncDays` 1–365, `maxAttachmentMb` 1–25.
- **Admin usage (extra):** `GET /admin/usage` (SUPER_ADMIN / ADMIN) → `[{ userId, name, email, accounts, providers: {key: n}, errors }]`. This is metadata only.
- **OAuth start:** add `format=json`, or send `Accept: application/json`, to get `{ url }` instead of a 302. A `fetch` with a bearer token cannot follow a cross-origin redirect, so the frontend should use this and then set `window.location = url`. If OAuth is not configured, it returns 400 with a readable error.
- **Worker:** sync runs as polling (no IDLE): checked every 15 s, each account every `syncIntervalSec`. `MAIL_WORKER=off` disables the worker.
