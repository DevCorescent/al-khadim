/** Shapes of the /api/mail REST API (docs/mail/CONTRACT.md). */

export type MailView =
  | 'inbox' | 'unread' | 'starred' | 'snoozed' | 'sent' | 'drafts'
  | 'scheduled' | 'archive' | 'trash' | 'spam' | 'folder' | 'all';

export type MailCategory = 'primary' | 'updates' | 'promotions' | 'social' | 'notifications';
export type MailPriority = 'high' | 'normal' | 'low';
export type AuthType = 'password' | 'oauth_google' | 'oauth_microsoft';

export interface Address { name?: string | null; email: string }

export interface MailAccount {
  id: string;
  email: string;
  displayName: string;
  color: string;
  provider: string;
  authType: AuthType;
  status: 'active' | 'error' | 'paused';
  lastError?: string | null;
  lastSyncAt?: string | null;
  isDefault: boolean;
  unread: number;
  signatureHtml?: string | null;
}

export interface MailFolder {
  id: string;
  accountId: string;
  path: string;
  name: string;
  specialUse: 'inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'all' | 'flagged' | null;
  unreadCount: number;
  totalCount: number;
}

export interface MessageListItem {
  id: string;
  accountId: string;
  threadId: string;
  threadCount: number;
  subject: string;
  fromName?: string | null;
  fromEmail: string;
  to: Address[];
  date: string;
  snippet: string;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachments: boolean;
  category: MailCategory;
  priority: MailPriority;
  labels: string[];
  pinned: boolean;
  snoozedUntil?: string | null;
}

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  cid?: string | null;
  inline?: boolean;
}

export interface CrmMatch {
  client?: { id: string; name: string } | null;
  contact?: { id: string; name: string; clientId?: string } | null;
  candidate?: { id: string; name: string } | null;
}

export interface FullMessage extends MessageListItem {
  cc?: Address[];
  bcc?: Address[];
  replyTo?: Address[];
  messageId?: string | null;
  bodyHtml?: string | null;
  bodyText?: string | null;
  attachments: Attachment[];
  headers?: Record<string, string>;
  thread: MessageListItem[];
  crm?: CrmMatch | null;
  aiSummary?: AiSummary | null;
  listUnsubscribe?: string | null;
  /** The body references remote images (blocked unless `imagesShown`). */
  remoteImages?: boolean;
  imagesShown?: boolean;
  inReplyTo?: string | null;
  references?: string | null;
  bodyError?: string | null;
}

export interface MessagesPage { items: MessageListItem[]; nextCursor: string | null }

export interface MailCounts {
  total: { unread: number };
  accounts: Record<string, { unread: number; inbox: number }>;
  categories: Partial<Record<MailCategory, number>>;
  snoozed: number;
  drafts: number;
  scheduled?: number;
}

export type MessageAction =
  | 'priority' | 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'trash' | 'delete' | 'spam' | 'notspam'
  | 'move' | 'label' | 'unlabel' | 'snooze' | 'unsnooze' | 'pin' | 'unpin' | 'category';

export interface ServerSettings { host: string; port: number; secure: boolean | 'ssl' | 'starttls' }

export interface ProviderPreset {
  key: string;
  name: string;
  logo?: string;
  imap: ServerSettings;
  smtp: ServerSettings;
  auth: AuthType[];
  help?: { steps: string[]; appPasswordUrl?: string; notes?: string };
  /** Set by the API when this provider's OAuth client is configured. */
  oauthConfigured?: boolean;
}

export interface DetectResult {
  provider: string | null;
  confidence?: number | string;
  settings: { imap: ServerSettings; smtp: ServerSettings };
  auth: AuthType[];
  name?: string | null;
  logo?: string | null;
  oauthConfigured?: { google: boolean; microsoft: boolean };
}

export interface TestResult {
  ok: boolean;
  imap: { ok: boolean; error?: string };
  smtp: { ok: boolean; error?: string };
}

export interface Contact { name?: string | null; email: string; source?: string }

export interface UploadedFile { id: string; filename: string; size: number; contentType: string }

export interface OutboxItem {
  id: string;
  accountId: string;
  sendAt: string;
  scheduled?: boolean;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled';
  error?: string | null;
  to?: (Address | string)[];
  cc?: (Address | string)[];
  bcc?: (Address | string)[];
  subject?: string;
  snippet?: string;
  html?: string;
  attachments?: string[];
  inReplyTo?: string | null;
  references?: string | null;
  createdAt?: string;
}

export interface AiSummary { summary: string; keyPoints: string[]; actionItems: string[] }
export interface SmartReply { label: string; text: string }

export interface MailNotification {
  id: string; accountId: string; fromName?: string | null; fromEmail?: string; subject: string; snippet?: string; date: string;
}

export interface MailSettings {
  google: { clientId: string; clientSecretSet: boolean };
  microsoft: { clientId: string; clientSecretSet: boolean; tenant: string };
  syncIntervalSec: number;
  initialSyncDays: number;
  maxAttachmentMb: number;
  redirectUris?: { google?: string; microsoft?: string };
}
