// Ported from api/src/ai/quickActions.js
/**
 * Curated follow-up question suggestions ("quick actions"), keyed by which
 * tool(s) a turn actually called. Deliberately NOT model-generated — a fixed,
 * hand-picked list per tool means suggestions are always sensible and never
 * hallucinated, at the cost of not being personalized to the exact answer.
 */
const SUGGESTIONS: Record<string, string[]> = {
  // Recruitment
  searchCandidates: ['Show me the candidate pipeline by status', 'Which candidates have interviews scheduled?'],
  getCandidatePipelineSummary: ['Show me all new candidates', 'What is the interview outcome rate?'],
  searchJobs: ['Which jobs have the lowest fill rate?', 'Show me upcoming interviews'],
  getJobFillRateReport: ['List jobs that are still open', 'Show me recent interview outcomes'],
  getUpcomingInterviews: ['Summarize interview outcomes', 'Show me the candidate pipeline'],
  getInterviewOutcomesReport: ['Show me upcoming interviews', 'Show me the job fill rate report'],

  // HR
  searchEmployees: ['Show me employees with expiring documents', "What's the attendance summary this month?"],
  getAttendanceSummary: ['Show me pending leave requests', 'List employees with expiring documents'],
  getLeaveBalanceReport: ['Summarize attendance this month', 'Show me employees with expiring documents'],
  getExpiringDocumentsReport: ['Show me the attendance summary', 'List all active employees'],

  // Finance
  searchInvoices: ['Summarize revenue by month', 'Show me the expense breakdown by category'],
  getRevenueSummary: ['Break down expenses by category', 'Show me the budget vs actual report'],
  searchExpenses: ['Break down expenses by category', "Show me this month's budget vs actual"],
  getExpenseBreakdownByCategory: ['Show me the budget vs actual report', 'Summarize revenue this year'],
  searchPayrollRecords: ["Summarize this month's payroll", 'Show me bank account balances'],
  getPayrollSummary: ['Show me bank account balances', 'Break down expenses by category'],
  getBankAccountBalances: ['Summarize revenue this year', "Show me this month's expenses"],
  getBudgetVsActualReport: ['Break down expenses by category', "Summarize this month's payroll"],

  // CRM
  searchClients: ['Show me the sales pipeline', 'List recent activity for our clients'],
  searchDeals: ['Show me the sales pipeline by stage', "What's our deal win/loss rate?"],
  getSalesPipelineReport: ["What's our win/loss rate?", 'Show me deals in negotiation'],
  getDealWinLossReport: ['Show me the sales pipeline', 'List recent CRM activity'],
  getRecentActivities: ['Show me the sales pipeline', 'List open deals by stage'],

  // Insights
  lookupRecords: ['Show me open tasks for this client', 'What does this client owe us?'],
  getBusinessOverview: ['Show receivables aging', 'Which tasks are overdue?', 'Who is absent today?'],
  getReceivablesAging: ['Show the statement for the top client', 'Draft a follow-up task for the most overdue client'],
  getClientStatement: ['Show receivables aging for all clients', 'Log a call with this client'],
  getTasks: ['Show overdue tasks for the team', 'Create a follow-up call for tomorrow'],
  getAttendanceToday: ['Who was absent most this month?', 'Show timesheets awaiting approval'],
  getAttendanceByEmployee: ["Who is absent or late today?", 'Show leave balances'],
  getTimesheetStatus: ['Approve the oldest submitted timesheet', 'Who is absent today?'],
  getLeaveBalances: ['Show pending leave requests', 'Chart approved leave days by month this year'],
  getComplianceStatus: ['Which visas expire in the next 60 days?', 'Show headcount by client'],
  getHeadcount: ['Show headcount by department', 'Which documents are expired?'],
  getEmailStats: ['List my email automations', 'Draft a newsletter campaign to clients'],
  buildReport: ['Show the same as a bar chart by status', 'Break this down by month for this year'],
  findTutorials: ['Show me the first step on the page'],
  getTutorial: ['What is the next step?', 'Show me on the page'],

  // Cross-module
  getCompanyKPISummary: ['Give me a financial KPI summary', 'Show me the candidate pipeline'],
  getFinancialKPISummary: ['Break down expenses by category', 'Show me bank account balances'],
};

const FALLBACK = [
  'Give me a business overview',
  'What needs my attention today?',
];

/**
 * @param toolNames - tools actually called during this turn, in call order
 * @returns up to `limit` unique, curated follow-up questions
 */
export function getQuickActionsForTools(toolNames: string[], limit = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of toolNames || []) {
    for (const suggestion of SUGGESTIONS[name] || []) {
      if (!seen.has(suggestion)) {
        seen.add(suggestion);
        out.push(suggestion);
        if (out.length >= limit) return out;
      }
    }
  }
  if (out.length === 0) {
    return FALLBACK.slice(0, limit);
  }
  return out;
}

/**
 * Welcome-screen prompts, keyed by the tool that answers them. The welcome
 * screen only shows prompts whose tool the user is permitted to call, grouped
 * Ask / Report / Automate / Learn.
 */
const WELCOME: { tool: string; group: 'ask' | 'report' | 'automate' | 'learn'; prompt: string }[] = [
  { tool: 'getBusinessOverview', group: 'report', prompt: 'How is the business doing this month?' },
  { tool: 'getReceivablesAging', group: 'report', prompt: 'Show receivables aging by client' },
  { tool: 'buildReport', group: 'report', prompt: 'Chart new candidates by month this year' },
  { tool: 'buildReport', group: 'report', prompt: 'Invoiced amount by client this year as a bar chart' },
  { tool: 'getHeadcount', group: 'report', prompt: 'Headcount by client' },
  { tool: 'getComplianceStatus', group: 'report', prompt: 'Which employee documents expire in the next 30 days?' },
  { tool: 'getSalesPipelineReport', group: 'report', prompt: 'Show the sales pipeline by stage' },
  { tool: 'getEmailStats', group: 'report', prompt: 'How did our emails perform in the last 30 days?' },
  { tool: 'getTasks', group: 'ask', prompt: 'Which of my tasks are overdue?' },
  { tool: 'getAttendanceToday', group: 'ask', prompt: 'Who is absent or late today?' },
  { tool: 'getTimesheetStatus', group: 'ask', prompt: 'Which timesheets are waiting for approval?' },
  { tool: 'getLeaveBalanceReport', group: 'ask', prompt: 'Show pending leave requests' },
  { tool: 'getUpcomingInterviews', group: 'ask', prompt: 'What interviews are coming up this week?' },
  { tool: 'searchJobs', group: 'ask', prompt: 'Which job orders are open right now?' },
  { tool: 'lookupRecords', group: 'ask', prompt: 'Find a record by name or number…' },
  { tool: 'proposeCreateTask', group: 'automate', prompt: 'Create a follow-up call task for tomorrow at 10am' },
  { tool: 'proposeLeaveDecision', group: 'automate', prompt: 'Approve the pending leave request of…' },
  { tool: 'proposeApproveTimesheet', group: 'automate', prompt: 'Approve the submitted timesheet of…' },
  { tool: 'proposeScheduleInterview', group: 'automate', prompt: 'Schedule an interview for a candidate' },
  { tool: 'proposeDraftEmailCampaign', group: 'automate', prompt: 'Draft a campaign email to all clients' },
  { tool: 'proposeEmailAutomation', group: 'automate', prompt: 'Set up a reminder email when a document is expiring' },
  { tool: 'proposeCreateDeal', group: 'automate', prompt: 'Create a deal for a client' },
  { tool: 'findTutorials', group: 'learn', prompt: 'How do I create and send an invoice?' },
  { tool: 'findTutorials', group: 'learn', prompt: 'How do I add a new candidate?' },
  { tool: 'findTutorials', group: 'learn', prompt: 'How do I approve a leave request?' },
  { tool: 'findTutorials', group: 'learn', prompt: 'What can this page do?' },
];

/** Grouped welcome prompts for the tools a user may call (max `perGroup` each). */
export function getWelcomePrompts(toolNames: string[], perGroup = 4) {
  const allowed = new Set(toolNames);
  const out: Record<'ask' | 'report' | 'automate' | 'learn', string[]> = { ask: [], report: [], automate: [], learn: [] };
  for (const w of WELCOME) {
    if (allowed.has(w.tool) && out[w.group].length < perGroup && !out[w.group].includes(w.prompt)) out[w.group].push(w.prompt);
  }
  return out;
}
