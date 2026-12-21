// The feedback form's link to the platform, which opens a GitHub issue
// (chili-platform#241). The GitHub token stays on the platform.
import type { Transport } from './transport';

export type FeedbackKind = 'bug' | 'idea' | 'other';

/** chili-platform src/app/feedback.py. */
export const FEEDBACK_LIMITS = { title: 120, message: 5000 } as const;

/** Where feedback issues go, and where signed-out people can write one. */
export const FEEDBACK_REPO_URL = 'https://github.com/chili-chip/chili-creator';

export interface Feedback {
  kind: FeedbackKind;
  title: string;
  message: string;
  context?: { engine?: string; app_version?: string };
}

export interface FeedbackIssue {
  number: number;
  url: string;
}

export function createFeedbackService(transport: Transport) {
  return {
    send: (feedback: Feedback) =>
      transport.request<FeedbackIssue>('/feedback/', { method: 'POST', body: JSON.stringify(feedback) }),
  };
}

export type FeedbackService = ReturnType<typeof createFeedbackService>;
