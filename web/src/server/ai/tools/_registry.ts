// Ported from api/src/ai/tools/_registry.js
/**
 * Collects every domain tool file in this directory and flattens their
 * default-exported tool arrays into one registry. (The Express version
 * auto-discovered files with fs.readdirSync; a bundled Next.js server can't
 * require files dynamically, so the list below is explicit — add new domain
 * files here.)
 *
 * This is the AI assistant's actual security boundary — never the system
 * prompt. Every staff tool declares the module permission(s) it needs
 * (`permission`, any-of; the same module/action matrix the Roles & Permissions
 * page edits, custom roles included). `getToolsForUser()` filters which tool
 * *definitions* (name + description + parameter schema) are even sent to the
 * model for a request, so a user without a module's permission cannot discover
 * that tool exists at all. `executeTool()` re-checks the same permission
 * independently before running a handler, so even a hallucinated or
 * maliciously-crafted tool call (e.g. from a prompt-injection payload embedded
 * in untrusted user-submitted text) cannot reach Prisma for a module outside
 * the caller's permissions.
 *
 * The anonymous public widget path (getPublicTools / executePublicTool) is
 * unchanged: only tools whose `allowedRoles` include the 'PUBLIC' sentinel.
 */
import { effectivePermissions, type Permissions } from '../../permissions';
import { CACHEABLE_TOOLS, cacheKey, cached } from '../toolCache';
import { validateArgs } from '../validateArgs';
import actions from './actions';
import crm from './crm';
import finance from './finance';
import guide from './guide';
import hr from './hr';
import insights from './insights';
import publicTools from './public';
import recruitment from './recruitment';
import reportBuilder from './reportBuilder';
import reports from './reports';

export interface AiToolTable {
  columns: { key: string; label: string }[];
  rows: Record<string, any>[];
}

export interface AiToolChart {
  type: 'bar' | 'line' | 'pie';
  xKey: string;
  series: { key: string; label: string }[];
  /** Defaults to table.rows. */
  data?: Record<string, any>[];
}

export interface AiToolResult {
  summary: string;
  table?: AiToolTable;
  chart?: AiToolChart;
  [key: string]: any;
}

export interface ToolPermission { module: string; action: string }

/** What the welcome screen groups a tool's suggestions under. */
export type ToolGroup = 'ask' | 'report' | 'automate' | 'learn';

export interface AiUser {
  id: string;
  role: string;
  name?: string | null;
  customRole?: string | null;
  permissions?: unknown;
  [key: string]: any;
}

export interface AiToolContext {
  user: AiUser;
  /** Effective permissions of `user`, computed once per request. */
  perms: Permissions;
  /** Module check against `perms` (SUPER_ADMIN always true). */
  can: (module: string, action?: string) => boolean;
  conversationId?: string;
  [key: string]: any;
}

export interface AiTool {
  name: string;
  description: string;
  parameters: Record<string, any>;
  /**
   * Module permission(s) needed — the tool is available when ANY of them is held.
   * Required for every staff tool.
   */
  permission?: ToolPermission | ToolPermission[];
  /** Only for the anonymous public widget: ['PUBLIC']. Staff tools are gated by `permission`. */
  allowedRoles?: string[];
  group?: ToolGroup;
  handler: (args: any, ctx: AiToolContext) => Promise<AiToolResult>;
}

export class ToolError extends Error {}

const TOOL_FILES: [string, AiTool[]][] = [
  ['actions.ts', actions],
  ['crm.ts', crm],
  ['finance.ts', finance],
  ['guide.ts', guide],
  ['hr.ts', hr],
  ['insights.ts', insights],
  ['public.ts', publicTools],
  ['recruitment.ts', recruitment],
  ['reportBuilder.ts', reportBuilder],
  ['reports.ts', reports],
];

const isPublicTool = (t: AiTool) => !!t.allowedRoles?.includes('PUBLIC');
const permList = (t: AiTool): ToolPermission[] => (t.permission ? (Array.isArray(t.permission) ? t.permission : [t.permission]) : []);

function loadAllTools() {
  const all: (AiTool & { file: string })[] = [];
  const seenNames = new Set<string>();

  for (const [file, tools] of TOOL_FILES) {
    if (!Array.isArray(tools)) {
      throw new Error(`[ai/tools] ${file} must default-export an array of tool definitions`);
    }
    for (const tool of tools) {
      if (!tool.name || !tool.description || !tool.parameters || typeof tool.handler !== 'function') {
        throw new Error(`[ai/tools] ${file} has a malformed tool definition (missing name/description/parameters/handler)`);
      }
      // Fail closed: a staff tool without a permission would otherwise be invisible
      // to everyone — or, worse, someone might "fix" that by allowing everyone.
      if (!isPublicTool(tool) && !permList(tool).length) {
        throw new Error(`[ai/tools] staff tool "${tool.name}" in ${file} has no permission`);
      }
      if (seenNames.has(tool.name)) {
        throw new Error(`[ai/tools] duplicate tool name "${tool.name}" (found in ${file})`);
      }
      seenNames.add(tool.name);
      all.push({ ...tool, file });
    }
  }
  return all;
}

// Loaded once at module load; tool definitions are static code, not admin-editable data.
export const ALL_TOOLS = loadAllTools();
const TOOL_MAP = new Map(ALL_TOOLS.map((t) => [t.name, t]));

function toOpenAiTool(t: AiTool) {
  return { type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.parameters } };
}

/** Permission checker over a precomputed permission set. */
export function permissionChecker(user: Pick<AiUser, 'role'>, perms: Permissions) {
  return (module: string, action = 'view') => user.role === 'SUPER_ADMIN' || !!perms[module]?.includes(action);
}

/** Effective permissions + checker for a staff user; compute once per request and pass around. */
export async function permissionContext(user: AiUser): Promise<{ perms: Permissions; can: (m: string, a?: string) => boolean }> {
  const perms = await effectivePermissions(user as any);
  return { perms, can: permissionChecker(user, perms) };
}

function staffToolAllowed(t: AiTool, can: (m: string, a?: string) => boolean) {
  if (isPublicTool(t)) return false; // public widget tools are never offered to staff chat
  return permList(t).some((p) => can(p.module, p.action));
}

/** Staff tools this user may call (definitions, not OpenAI-shaped). */
export async function getToolDefsForUser(user: AiUser, pc?: { can: (m: string, a?: string) => boolean }) {
  const { can } = pc || (await permissionContext(user));
  return ALL_TOOLS.filter((t) => staffToolAllowed(t, can));
}

/** OpenAI-shaped tool list, filtered to the tools this user's permissions allow. */
export async function getToolsForUser(user: AiUser, pc?: { can: (m: string, a?: string) => boolean }) {
  return (await getToolDefsForUser(user, pc)).map(toOpenAiTool);
}

/**
 * @deprecated Role-preset approximation kept for old callers; ignores custom roles and
 * per-user permissions. Use getToolsForUser().
 */
export async function getToolsForRole(role: string) {
  return getToolsForUser({ id: '', role, customRole: null, permissions: null });
}

/** Run a tool by name, re-checking the user's permissions independently of getToolsForUser(). */
export async function executeTool(
  name: string,
  args: any,
  user: AiUser,
  ctx: Partial<AiToolContext> = {},
): Promise<AiToolResult> {
  const tool = TOOL_MAP.get(name);
  if (!tool || isPublicTool(tool)) throw new ToolError(`Unknown tool: ${name}`);
  const pc = ctx.perms ? { perms: ctx.perms, can: permissionChecker(user, ctx.perms) } : await permissionContext(user);
  if (!staffToolAllowed(tool, pc.can)) {
    throw new ToolError(`You don't have permission to use ${name}`);
  }
  // Schema check + light repair (enum case, numeric strings, dates) with model-readable errors.
  const safeArgs = validateArgs(name, args, tool.parameters);
  const run = () => withTimeout(tool.handler(safeArgs, { ...ctx, user, perms: pc.perms, can: pc.can }), TOOL_TIMEOUT_MS, name);
  // Read-only tools with a short-TTL cache, keyed by user + permission set + args
  // (checked only after the permission re-check above).
  const ttl = CACHEABLE_TOOLS[name];
  return ttl ? cached(cacheKey(name, user.id, pc.perms, safeArgs), ttl, run) : run();
}

const TOOL_TIMEOUT_MS = 25_000;

function withTimeout<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ToolError(`${name} took too long (over ${ms / 1000}s). Try a narrower question (shorter date range or one client).`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Tools with no role restriction at all — used by the unauthenticated public route. */
export function getPublicTools() {
  return ALL_TOOLS.filter(isPublicTool).map(toOpenAiTool);
}

export async function executePublicTool(name: string, args: any, ctx: Record<string, any> = {}) {
  const tool = TOOL_MAP.get(name);
  if (!tool || !isPublicTool(tool)) throw new ToolError(`Unknown tool: ${name}`);
  return tool.handler(args || {}, ctx as any);
}
