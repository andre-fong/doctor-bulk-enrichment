import {
  BUG_REPORT_ENDPOINT,
  BUG_REPORT_MAX_DESCRIPTION,
  BUG_REPORT_MAX_URL,
  BUG_REPORT_MIN_DESCRIPTION,
} from '../config/bug-report';

export interface BugReportPayload {
  url: string;
  description: string;
  extensionVersion: string;
  userAgent: string;
  recentErrors: string[];
  website: string;
}

export interface BugReportValidationErrors {
  url?: string;
  description?: string;
}

export interface BugReportResult {
  success: true;
  issueNumber: number;
  issueUrl?: string;
}

/**
 * Firefox data collection categories a bug report transmits. Must match the
 * `data_collection_permissions.optional` list in wxt.config.ts.
 */
export const BUG_REPORT_DATA_COLLECTION = ['technicalAndInteraction', 'browsingActivity'];

export const BUG_REPORT_CONSENT_DENIED_MESSAGE =
  'Sending a report needs your permission to share the page URL and basic diagnostic info. Please allow it to submit.';

interface DataCollectionPermissionsApi {
  request: (permissions: { data_collection: string[] }) => Promise<boolean>;
}

/**
 * True when running on a Firefox extension page (moz-extension://).
 */
export function isFirefoxExtensionPage(protocol: string | undefined = globalThis.location?.protocol): boolean {
  return protocol === 'moz-extension:';
}

/**
 * Asks Firefox for the optional data collection consent declared in the manifest.
 * Must be called synchronously from a user gesture (before any `await`), since
 * Firefox only shows the prompt during user activation. No-op on Chrome.
 */
export async function ensureBugReportConsent(
  permissions: DataCollectionPermissionsApi | undefined,
  isFirefox: boolean
): Promise<boolean> {
  if (!isFirefox) return true;
  if (!permissions || typeof permissions.request !== 'function') return false;
  try {
    return await permissions.request({ data_collection: [...BUG_REPORT_DATA_COLLECTION] });
  } catch {
    return false;
  }
}

/**
 * Checks whether a string parses as a valid http:// or https:// URL.
 */
export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates that a returned GitHub issue link stays strictly on https://github.com/<path>.
 */
export function isSafeGithubIssueUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.origin === 'https://github.com' && parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

/**
 * Validates user-editable bug report fields on the client before submitting.
 */
export function validateBugReportInput(input: {
  url: string;
  description: string;
}): BugReportValidationErrors {
  const errors: BugReportValidationErrors = {};
  const url = input.url.trim();
  const description = input.description.trim();

  if (!url) {
    errors.url = 'Page URL is required.';
  } else if (url.length > BUG_REPORT_MAX_URL) {
    errors.url = `Page URL must be ${BUG_REPORT_MAX_URL} characters or fewer.`;
  } else if (!isHttpUrl(url)) {
    errors.url = 'Enter a valid http:// or https:// URL.';
  }

  if (description.length < BUG_REPORT_MIN_DESCRIPTION) {
    errors.description = `Please enter at least ${BUG_REPORT_MIN_DESCRIPTION} characters.`;
  } else if (description.length > BUG_REPORT_MAX_DESCRIPTION) {
    errors.description = `Description must be ${BUG_REPORT_MAX_DESCRIPTION} characters or fewer.`;
  }

  return errors;
}

/**
 * Submits a validated bug report payload to the Vercel serverless endpoint.
 */
export async function submitBugReport(
  payload: BugReportPayload,
  signal?: AbortSignal
): Promise<BugReportResult> {
  let res: Response;
  try {
    res = await fetch(BUG_REPORT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    throw new Error('Unable to reach the bug report service. Please check your connection and try again.');
  }

  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const serverError = typeof data?.error === 'string' ? data.error.trim() : '';
    throw new Error(serverError || 'Something went wrong while submitting your report. Please try again.');
  }

  if (data?.success !== true || typeof data?.issueNumber !== 'number') {
    throw new Error('Something went wrong while submitting your report. Please try again.');
  }

  const result: BugReportResult = {
    success: true,
    issueNumber: data.issueNumber,
  };
  if (isSafeGithubIssueUrl(data.issueUrl)) {
    result.issueUrl = data.issueUrl;
  }

  return result;
}
