// Shared types for the admin AI assistant panel. Mirrors the wire shapes
// produced by api/src/routes/aiAssistant.js (see that file for the source of
// truth on SSE event payloads and REST response shapes).

export interface ToolTableColumn {
  key: string;
  label: string;
}

export interface ToolTable {
  columns: ToolTableColumn[];
  rows: Record<string, any>[];
}

export interface ToolChart {
  type: 'bar' | 'line' | 'pie';
  xKey: string;
  series: { key: string; label: string }[];
  /** Defaults to table.rows. */
  data?: Record<string, any>[];
}

export type PendingFieldInput = 'text' | 'textarea' | 'date' | 'datetime' | 'number' | 'select';

export interface PendingField {
  key: string;
  label: string;
  value: string | number | null;
  editable?: boolean;
  input?: PendingFieldInput;
  options?: string[];
}

/** A proposed action awaiting the user's confirmation (server: src/server/ai/pendingActions.ts). */
export interface PendingAction {
  id: string;
  kind: string;
  title: string;
  summary: string;
  fields: PendingField[];
  permission: { module: string; action: string };
  status: 'PENDING' | 'EXECUTING' | 'CONFIRMED' | 'CANCELLED' | 'FAILED';
  createdAt: string;
  expiresAt: string;
  result?: { message: string; href?: string | null; recordId?: string | null };
  error?: string | null;
  decidedAt?: string;
  decidedBy?: string;
}

/** Step-by-step guide block from the getTutorial tool. */
export interface GuideBlock {
  tutorialId: string;
  title: string;
  summary: string;
  category: string;
  route: string;
  minutes: number;
  steps: { title: string; body: string; route: string | null; tip: string | null; hasTarget: boolean }[];
}

export interface StructuredResult {
  summary: string;
  table?: ToolTable;
  chart?: ToolChart;
  pendingAction?: PendingAction;
  guide?: GuideBlock;
}

export interface ToolResultEvent extends StructuredResult {
  name: string;
}

/** One rendered block inside an assistant turn: either streaming/streamed
 * prose, or a tool result rendered as its own block. */
export type AssistantBlock =
  | { type: 'text'; content: string }
  | { type: 'tool_result'; result: ToolResultEvent };

/** A tool the model is currently running ("Checking invoices…" chip). */
export interface ToolActivity {
  id: string;
  name: string;
  label: string;
  done?: boolean;
}

export type ChatRole = 'SYSTEM' | 'USER' | 'ASSISTANT' | 'TOOL';

/** A message as it renders in the UI. For USER messages, `content` is the
 * prose. For ASSISTANT messages, `blocks` interleaves prose + tool results
 * in the order they arrived (or were stored). */
export interface UiMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content?: string;
  blocks?: AssistantBlock[];
  structured?: StructuredResult | null;
  pending?: boolean;
  error?: string;
  /** Curated follow-up questions suggested after this turn (admin turns only). */
  quickActions?: string[];
  /** Tool calls of this turn, for the live activity chips. */
  activity?: ToolActivity[];
  /** True once the turn finished streaming (enables confirm buttons). */
  complete?: boolean;
}

export interface WelcomeSuggestions {
  groups: { ask: string[]; report: string[]; automate: string[]; learn: string[] };
  canAct: boolean;
  toolCount: number;
}

export interface ConversationSummary {
  id: string;
  title: string | null;
  lastMessageAt: string;
  createdAt: string;
}

export interface ConversationListResponse {
  data: ConversationSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface StoredMessage {
  id: string;
  role: ChatRole;
  content: string | null;
  toolCalls?: any;
  toolCallId?: string | null;
  toolName?: string | null;
  structured?: StructuredResult | null;
  model?: string | null;
  createdAt: string;
}

export interface ConversationDetail {
  id: string;
  title: string | null;
  lastMessageAt: string;
  createdAt: string;
  messages: StoredMessage[];
}
