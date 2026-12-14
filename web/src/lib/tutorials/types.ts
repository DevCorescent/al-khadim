/**
 * Tutorial content model — shared by the Help centre / guided tours (client),
 * the global search (client) and the AI assistant's guide tool (server).
 * Keep this file free of React / browser imports.
 */
export type TutorialCategory =
  | 'Getting started' | 'CRM' | 'Finance' | 'Recruitment' | 'HR' | 'Emails' | 'Website' | 'Team' | 'Settings' | 'AI';

export interface TutorialStep {
  title: string;
  /** Plain-language instruction (1–3 sentences). Markdown **bold** allowed. */
  body: string;
  /** Page the step happens on; the tour navigates there first when it differs. */
  route?: string;
  /** CSS selector of the element to spotlight, preferably `[data-tour="…"]`. Omit for a centred card. */
  target?: string;
  /** What the user does on this step. */
  action?: 'click' | 'type' | 'select' | 'review' | 'drag';
  tip?: string;
}

export interface Tutorial {
  id: string;                 // kebab-case, stable
  title: string;              // "Create and send an invoice"
  summary: string;            // one sentence
  category: TutorialCategory;
  /** Route where the workflow starts; also decides visibility via canViewPath(user, route). */
  route: string;
  minutes: number;
  keywords: string[];
  steps: TutorialStep[];
  related?: string[];         // other tutorial ids
  /**
   * Extra pages this tutorial is relevant to (for "For this page" in the Help centre),
   * e.g. detail pages. A trailing `/*` matches any sub-path: '/admin/crm/invoices/*'.
   */
  pages?: string[];
}
