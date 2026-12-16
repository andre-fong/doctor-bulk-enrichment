import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUG_REPORT_DATA_COLLECTION,
  ensureBugReportConsent,
  isFirefoxExtensionPage,
  isHttpUrl,
  isSafeGithubIssueUrl,
  submitBugReport,
  validateBugReportInput,
  type BugReportPayload,
} from '@/lib/bug-report/client';
import { RECENT_ERRORS_STORAGE_KEY } from '@/lib/config/bug-report';
import {
  formatErrorEntry,
  getRecentErrors,
  installGlobalErrorCapture,
  isExtensionOriginError,
  recordRecentError,
} from '@/lib/storage/error-log';

function makePayload(overrides: Partial<BugReportPayload> = {}): BugReportPayload {
  return {
    url: 'https://example.org/directory',
    description: 'Pagination stops after clicking next on page 2.',
    extensionVersion: '1.0.0',
    userAgent: 'Mozilla/5.0 Test',
    recentErrors: [],
    website: '',
    ...overrides,
  };
}

describe('bug-report client helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates HTTP/HTTPS URLs and safe GitHub issue URLs', () => {
    expect(isHttpUrl('https://example.com/path?a=1')).toBe(true);
    expect(isHttpUrl('http://127.0.0.1:4173/mock')).toBe(true);
    expect(isHttpUrl('chrome://extensions')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('not a url')).toBe(false);

    expect(
      isSafeGithubIssueUrl('https://github.com/andre-fong/doctor-bulk-enrichment/issues/12')
    ).toBe(true);
    expect(isSafeGithubIssueUrl('https://evil.example/andre-fong/issues/12')).toBe(false);
    expect(isSafeGithubIssueUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeGithubIssueUrl('https://github.com/')).toBe(false);
  });

  it('validates user bug report inputs cleanly', () => {
    expect(
      validateBugReportInput({
        url: 'https://example.org/search',
        description: 'Valid bug report text',
      })
    ).toEqual({});

    expect(
      validateBugReportInput({
        url: '',
        description: 'short',
      })
    ).toEqual({
      url: 'Page URL is required.',
      description: 'Please enter at least 10 characters.',
    });

    expect(
      validateBugReportInput({
        url: `https://example.org/${'x'.repeat(500)}`,
        description: 'x'.repeat(3001),
      })
    ).toEqual({
      url: 'Page URL must be 500 characters or fewer.',
      description: 'Description must be 3000 characters or fewer.',
    });

    expect(
      validateBugReportInput({
        url: 'ftp://example.org/file',
        description: 'Long enough description text',
      })
    ).toEqual({
      url: 'Enter a valid http:// or https:// URL.',
    });
  });

  it('handles success, non-GitHub issueUrl stripping, 429 messages, network errors, and aborts', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // Success with GitHub issueUrl
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          issueNumber: 7,
          issueUrl: 'https://github.com/andre-fong/doctor-bulk-enrichment/issues/7',
        }),
        { status: 201 }
      )
    );
    await expect(submitBugReport(makePayload())).resolves.toEqual({
      success: true,
      issueNumber: 7,
      issueUrl: 'https://github.com/andre-fong/doctor-bulk-enrichment/issues/7',
    });

    // Success without issueUrl or with untrusted issueUrl stripped
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          issueNumber: 0,
          issueUrl: 'https://phishing.example/login',
        }),
        { status: 201 }
      )
    );
    const stripped = await submitBugReport(makePayload());
    expect(stripped).toEqual({ success: true, issueNumber: 0 });
    expect(stripped.issueUrl).toBeUndefined();

    // 429 rate-limit message surfaced verbatim
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'Too many bug reports submitted. Please try again later.',
        }),
        { status: 429 }
      )
    );
    await expect(submitBugReport(makePayload())).rejects.toThrow(
      'Too many bug reports submitted. Please try again later.'
    );

    // Network failure
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(submitBugReport(makePayload())).rejects.toThrow(
      'Unable to reach the bug report service. Please check your connection and try again.'
    );

    // AbortError rethrown directly
    const abortErr = new DOMException('Aborted', 'AbortError');
    fetchMock.mockRejectedValueOnce(abortErr);
    await expect(submitBugReport(makePayload())).rejects.toBe(abortErr);
  });

  it('requests optional Firefox data collection consent only on moz-extension pages', async () => {
    expect(isFirefoxExtensionPage('moz-extension:')).toBe(true);
    expect(isFirefoxExtensionPage('chrome-extension:')).toBe(false);
    expect(isFirefoxExtensionPage('https:')).toBe(false);
    expect(isFirefoxExtensionPage(undefined)).toBe(false);

    const requestMock = vi.fn().mockResolvedValue(true);
    const permissions = { request: requestMock };

    // Non-Firefox skips prompt completely
    await expect(ensureBugReportConsent(permissions, false)).resolves.toBe(true);
    expect(requestMock).not.toHaveBeenCalled();

    // Firefox grants consent
    await expect(ensureBugReportConsent(permissions, true)).resolves.toBe(true);
    expect(requestMock).toHaveBeenCalledWith({
      data_collection: BUG_REPORT_DATA_COLLECTION,
    });

    // Firefox denies consent
    requestMock.mockResolvedValueOnce(false);
    await expect(ensureBugReportConsent(permissions, true)).resolves.toBe(false);

    // Missing API or thrown error returns false safely
    await expect(ensureBugReportConsent(undefined, true)).resolves.toBe(false);
    requestMock.mockRejectedValueOnce(new Error('Not in user gesture'));
    await expect(ensureBugReportConsent(permissions, true)).resolves.toBe(false);
  });
});

describe('error-log buffer and global capture', () => {
  const originalConsoleError = console.error;
  const g = globalThis as unknown as Record<string, unknown>;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    console.error = originalConsoleError;
    delete g.chrome;
    delete g.browser;
    delete g.__mdeErrorCapture_sidepanel;
    delete g.__mdeErrorCapture_content;
    delete g.__mdeErrorCapture_background;
    vi.restoreAllMocks();
  });

  it('formats entries and detects extension-origin errors', () => {
    const formatted = formatErrorEntry(
      'extraction',
      'line 1\nline 2   extra spaces',
      '2026-12-15T12:00:00.000Z'
    );
    expect(formatted).toBe('[2026-12-15T12:00:00.000Z] [extraction] line 1 | line 2 extra spaces');

    expect(
      isExtensionOriginError(
        'chrome-extension://ext123/content-scripts/content.js',
        undefined,
        'chrome-extension://ext123/'
      )
    ).toBe(true);
    expect(
      isExtensionOriginError(
        'https://directory.example.org/app.js',
        'Error: fail\n at chrome-extension://ext123/content.js:12:4',
        'chrome-extension://ext123/'
      )
    ).toBe(true);
    expect(
      isExtensionOriginError(
        'https://directory.example.org/app.js',
        'Error: host error\n at https://directory.example.org/app.js:1:1',
        'chrome-extension://ext123/'
      )
    ).toBe(false);
  });

  it('maintains a serialized 10-entry ring buffer in storage.session and in-memory fallback', async () => {
    // 1. In-memory fallback (no storage.session)
    delete g.chrome;
    delete g.browser;

    await Promise.all(
      Array.from({ length: 14 }, (_, idx) => recordRecentError(`mem-err-${idx + 1}`))
    );
    const memErrors = await getRecentErrors();
    expect(memErrors).toHaveLength(10);
    expect(memErrors[0]).toBe('mem-err-5');
    expect(memErrors[9]).toBe('mem-err-14');

    // 2. Fresh module with stubbed chrome.storage.session
    vi.resetModules();
    const freshMod = await import('@/lib/storage/error-log');
    const store: Record<string, unknown> = {};
    g.chrome = {
      storage: {
        session: {
          async get(key?: string) {
            if (typeof key === 'string') {
              return { [key]: store[key] };
            }
            return { ...store };
          },
          async set(items: Record<string, unknown>) {
            Object.assign(store, items);
          },
        },
      },
    };

    await Promise.all(
      Array.from({ length: 12 }, (_, idx) => freshMod.recordRecentError(`session-err-${idx + 1}`))
    );
    const sessionErrors = await freshMod.getRecentErrors();
    expect(sessionErrors).toHaveLength(10);
    expect(sessionErrors[0]).toBe('session-err-3');
    expect(sessionErrors[9]).toBe('session-err-12');
    expect(store[RECENT_ERRORS_STORAGE_KEY]).toEqual(sessionErrors);
  });

  it('captures console.error and filters host-page ErrorEvents when configured', () => {
    const spyOriginal = vi.fn();
    console.error = spyOriginal;

    const captured: string[] = [];
    installGlobalErrorCapture('content', {
      filterExtensionOrigin: true,
      extensionOriginPrefix: 'chrome-extension://ext123/',
      onEntry: (entry) => captured.push(entry),
    });

    console.error('broken selector', new Error('missing node'));
    expect(spyOriginal).toHaveBeenCalledTimes(1);
    expect(captured.some((e) => e.includes('[content] console.error: broken selector'))).toBe(true);

    // Host page error should be ignored
    const hostEvent = new ErrorEvent('error', {
      filename: 'https://hospital.example.com/bundle.js',
      message: 'Host app error',
      error: new Error('Host app error'),
    });
    globalThis.dispatchEvent(hostEvent);
    expect(captured.some((e) => e.includes('Host app error'))).toBe(false);

    // Extension origin error should be captured
    const extEvent = new ErrorEvent('error', {
      filename: 'chrome-extension://ext123/content-scripts/content.js',
      message: 'Extension script crash',
      error: new Error('Extension script crash'),
    });
    globalThis.dispatchEvent(extEvent);
    expect(captured.some((e) => e.includes('Extension script crash'))).toBe(true);
  });
});
