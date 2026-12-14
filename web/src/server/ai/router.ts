/**
 * Cheap intent routing for the staff assistant: picks which of the user's
 * (already permission-filtered) tools to send to the model for one message, so
 * a turn doesn't pay for ~50 tool schemas when it needs three.
 *
 * This is a token/latency optimisation only — never a security boundary. The
 * input is always the output of getToolDefsForUser(), and executeTool() still
 * re-checks permissions for every call. When nothing matches (or the message
 * is very open-ended) every permitted tool is sent, so routing can narrow but
 * never hide a capability the user is entitled to.
 */
import type { AiTool } from './tools/_registry';

type Domain = 'finance' | 'crm' | 'hr' | 'recruitment' | 'email' | 'overview';

const DOMAIN_RE: Record<Domain, RegExp> = {
  finance: /invoic|revenue|income|turnover|paid|payment|collect|receivabl|owe[sd]?\b|outstanding|unpaid|overdue|aging|ageing|expense|spend|spent|cost|vendor|supplier|payroll|salar|wage|bank|balance|cash|budget|profit|margin|vat\b|tax|statement|financ|money|aed|quotation|proforma|credit note|billing|billed/i,
  crm: /client|customer|compan(y|ies)|deal|pipeline|lead|opportunit|enquir|inquir|follow.?up|task|to.?do|activit|call|meeting|win rate|won|lost|sales|crm|stage|prospect|account manager/i,
  hr: /employee|staff|worker|attendance|absent|absence|late|present|clock|check.?in|leave|vacation|holiday|sick|timesheet|overtime|headcount|department|document|visa|passport|emirates id|labou?r card|insurance|medical|compliance|expir|workforce|\bhr\b|deploy|on site|outsourc/i,
  recruitment: /candidate|\bcv\b|resume|applicant|\bjobs?\b|job order|vacanc|position|hiring|hire|recruit|interview|placement|shortlist|fill rate|offer|talent|nationalit/i,
  email: /e-?mail|campaign|newsletter|automation|open rate|click rate|unsubscrib|mailing/i,
  overview: /overview|how (is|are) (the )?(business|we|things|company)|kpi|dashboard|snapshot|at a glance|summar(y|ise|ize) (of )?(the )?(business|company|everything)|health|what needs (my )?attention|today'?s priorities/i,
};

const ACTION_RE = /\b(create|add|new|schedule|book|log|record|approve|reject|decline|draft|prepare|set ?up|assign|remind|follow ?up with|send|make|open a|register)\b/i;

/** Tool → domains. Tools not listed are "core" and always sent. */
const TOOL_DOMAINS: Record<string, Domain[]> = {
  // finance
  searchInvoices: ['finance'], getRevenueSummary: ['finance'], searchExpenses: ['finance'], getExpenseBreakdownByCategory: ['finance'],
  searchPayrollRecords: ['finance', 'hr'], getPayrollSummary: ['finance', 'hr'], getBankAccountBalances: ['finance'], getBudgetVsActualReport: ['finance'],
  getReceivablesAging: ['finance', 'crm'], getClientStatement: ['finance', 'crm'], getFinancialKPISummary: ['finance', 'overview'],
  // crm
  searchClients: ['crm'], searchDeals: ['crm'], getSalesPipelineReport: ['crm'], getDealWinLossReport: ['crm'], getRecentActivities: ['crm'], getTasks: ['crm'],
  proposeCreateTask: ['crm'], proposeCreateDeal: ['crm'], proposeLogClientActivity: ['crm'],
  // hr
  searchEmployees: ['hr'], getAttendanceSummary: ['hr'], getLeaveBalanceReport: ['hr'], getExpiringDocumentsReport: ['hr'],
  getAttendanceToday: ['hr'], getAttendanceByEmployee: ['hr'], getTimesheetStatus: ['hr'], getLeaveBalances: ['hr'], getComplianceStatus: ['hr'], getHeadcount: ['hr'],
  proposeLeaveDecision: ['hr'], proposeApproveTimesheet: ['hr'],
  // recruitment
  searchCandidates: ['recruitment'], getCandidatePipelineSummary: ['recruitment'], searchJobs: ['recruitment'], getJobFillRateReport: ['recruitment'],
  getUpcomingInterviews: ['recruitment'], getInterviewOutcomesReport: ['recruitment'], proposeCreateCandidate: ['recruitment'], proposeScheduleInterview: ['recruitment'],
  // email
  getEmailStats: ['email'], proposeDraftEmailCampaign: ['email'], proposeEmailAutomation: ['email'],
  // overview
  getBusinessOverview: ['overview'], getCompanyKPISummary: ['overview'],
};

/** Page module (from moduleForPath) → domain, so "this page" questions get the right tools. */
const MODULE_DOMAIN: Record<string, Domain> = {
  invoices: 'finance', finance: 'finance', payroll: 'finance', accounting: 'finance',
  clients: 'crm', enquiries: 'crm',
  employees: 'hr', attendance: 'hr', leave: 'hr', documents: 'hr',
  candidates: 'recruitment', jobs: 'recruitment', interviews: 'recruitment',
  emails: 'email', dashboard: 'overview',
};

export function domainsOf(text: string): Set<Domain> {
  const out = new Set<Domain>();
  for (const [d, re] of Object.entries(DOMAIN_RE) as [Domain, RegExp][]) if (re.test(text)) out.add(d);
  return out;
}

export interface RouteInput {
  message: string;
  /** Recent earlier user messages (newest last), for follow-ups like "and last month?". */
  recentUserMessages?: string[];
  /** Tools called in recent turns of this conversation. */
  recentToolNames?: string[];
  pageModule?: string | null;
  /** Guided tutorial mode only needs the guide tools. */
  tutorialMode?: boolean;
}

/**
 * Narrows `defs` (already permission-filtered) to the tools relevant for this
 * message. Returns `all: true` when it fell back to the full list.
 */
export function routeTools(defs: AiTool[], input: RouteInput): { tools: AiTool[]; domains: string[]; all: boolean } {
  const msg = input.message || '';
  const domains = domainsOf(msg);
  // A short follow-up ("and last month?", "only for Acme") inherits the previous turn's domains.
  const followUp = msg.trim().split(/\s+/).length <= 8 || /^(and|also|what about|how about|same|now|only|just|then|ok|okay|yes|no|that|those|it|them)\b/i.test(msg.trim());
  if (followUp || !domains.size) {
    for (const prev of (input.recentUserMessages || []).slice(-2)) for (const d of domainsOf(prev)) domains.add(d);
    for (const t of input.recentToolNames || []) for (const d of TOOL_DOMAINS[t] || []) domains.add(d);
  }
  if (input.pageModule && MODULE_DOMAIN[input.pageModule] && (!domains.size || /this page|here|this (list|screen|view|one)/i.test(msg))) {
    domains.add(MODULE_DOMAIN[input.pageModule]);
  }
  if (domains.has('overview')) { domains.add('finance'); domains.add('crm'); }

  if (input.tutorialMode) {
    const tools = defs.filter((t) => t.name === 'findTutorials' || t.name === 'getTutorial' || t.name === 'lookupRecords');
    return { tools: tools.length ? tools : defs, domains: ['guide'], all: !tools.length };
  }
  if (!domains.size) return { tools: defs, domains: [], all: true };

  const wantsAction = ACTION_RE.test(msg) || (input.recentToolNames || []).some((n) => n.startsWith('propose'));
  const tools = defs.filter((t) => {
    const ds = TOOL_DOMAINS[t.name];
    if (!ds) return true; // core: lookupRecords, buildReport, findTutorials, getTutorial, unknown/new tools
    if (!ds.some((d) => domains.has(d))) return false;
    return t.name.startsWith('propose') ? wantsAction : true;
  });
  return { tools, domains: Array.from(domains), all: tools.length === defs.length };
}
