// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface MockRes {
  statusCode: number;
  headers: Record<string, string>;
  bodyText: string;
  jsonBody: unknown;
  setHeader: (name: string, value: string) => void;
  getHeader: (name: string) => string | undefined;
  status: (code: number) => MockRes;
  json: (payload: unknown) => MockRes;
  end: (chunk?: string) => MockRes;
}

function createMockRes(): MockRes {
  const headers: Record<string, string> = {};
  const res: MockRes = {
    statusCode: 200,
    headers,
    bodyText: '',
    jsonBody: undefined,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.jsonBody = payload;
      res.bodyText = JSON.stringify(payload);
      return res;
    },
    end(chunk?: string) {
      if (typeof chunk === 'string') {
        res.bodyText = chunk;
        try {
          res.jsonBody = JSON.parse(chunk);
        } catch {
          // non-JSON body (e.g. 204)
        }
      }
      return res;
    },
  };
  return res;
}

type HandlerFn = (req: unknown, res: MockRes) => Promise<void>;

async function loadHandler(): Promise<HandlerFn> {
  // @ts-expect-error Vercel serverless function is plain ESM JS without type declarations
  const mod = await import('../../api/report-bug.js');
  return mod.default as HandlerFn;
}

describe('api/report-bug.js', () => {
  const originalEnv = { ...process.env };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00.000Z'));

    process.env = {
      ...originalEnv,
      GITHUB_TOKEN: 'ghp_test_secret_token',
    };
    delete process.env.GITHUB_REPO;
    delete process.env.ALLOWED_ORIGINS;

    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({
        number: 42,
        html_url: 'https://github.com/andre-fong/doctor-bulk-enrichment/issues/42',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it('handles OPTIONS preflight for chrome-extension:// and moz-extension:// origins', async () => {
    const handler = await loadHandler();

    for (const origin of [
      'chrome-extension://abcdefghijklmnop',
      'moz-extension://12345678-abcd-ef12-3456-7890abcdef12',
    ]) {
      const res = createMockRes();
      await handler({ method: 'OPTIONS', headers: { origin } }, res);

      expect(res.statusCode).toBe(204);
      expect(res.getHeader('access-control-allow-origin')).toBe(origin);
      expect(res.getHeader('vary')).toBe('Origin');
      expect(res.getHeader('access-control-allow-methods')).toBe('POST, OPTIONS');
      expect(res.getHeader('access-control-allow-headers')).toBe('Content-Type');
      expect(res.getHeader('access-control-expose-headers')).toBe('Retry-After');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects disallowed origins with 403 and no Access-Control-Allow-Origin', async () => {
    const handler = await loadHandler();

    for (const method of ['OPTIONS', 'POST']) {
      const res = createMockRes();
      await handler(
        {
          method,
          headers: { origin: 'https://evil.example' },
          body: {
            url: 'https://example.com',
            description: 'Valid description text',
          },
        },
        res
      );

      expect(res.statusCode).toBe(403);
      expect(res.getHeader('access-control-allow-origin')).toBeUndefined();
      expect(res.getHeader('vary')).toBe('Origin');
      expect(res.jsonBody).toEqual({ error: 'Origin not allowed.' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('honors ALLOWED_ORIGINS override and rejects unlisted extension origins', async () => {
    process.env.ALLOWED_ORIGINS = 'https://app.example.com, chrome-extension://customid';
    const handler = await loadHandler();

    const allowedRes = createMockRes();
    await handler(
      {
        method: 'OPTIONS',
        headers: { origin: 'https://app.example.com' },
      },
      allowedRes
    );
    expect(allowedRes.statusCode).toBe(204);
    expect(allowedRes.getHeader('access-control-allow-origin')).toBe('https://app.example.com');

    const rejectedRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { origin: 'chrome-extension://otherid' },
        body: { url: 'https://example.com', description: 'Enough details here' },
      },
      rejectedRes
    );
    expect(rejectedRes.statusCode).toBe(403);
    expect(rejectedRes.getHeader('access-control-allow-origin')).toBeUndefined();
  });

  it('rejects non-POST methods with 405 and Allow header', async () => {
    const handler = await loadHandler();
    const res = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: { origin: 'chrome-extension://abc123' },
      },
      res
    );

    expect(res.statusCode).toBe(405);
    expect(res.getHeader('allow')).toBe('POST, OPTIONS');
    expect(res.jsonBody).toEqual({ error: 'Method not allowed.' });
  });

  it('validates description, url, and invalid JSON with 400 responses', async () => {
    const handler = await loadHandler();

    const cases: Array<{ body: unknown; expectedError: string }> = [
      { body: { url: 'https://example.com', description: 'short' }, expectedError: 'at least 10' },
      {
        body: { url: 'https://example.com', description: 'a'.repeat(3001) },
        expectedError: '3000 characters or fewer',
      },
      { body: { url: '', description: 'Long enough description' }, expectedError: 'Page URL is required' },
      {
        body: { url: 'javascript:alert(1)', description: 'Long enough description' },
        expectedError: 'valid HTTP or HTTPS URL',
      },
      {
        body: { url: 'chrome://extensions', description: 'Long enough description' },
        expectedError: 'valid HTTP or HTTPS URL',
      },
      {
        body: {
          url: `https://example.com/${'a'.repeat(500)}`,
          description: 'Long enough description',
        },
        expectedError: '500 characters or fewer',
      },
    ];

    for (const [idx, testCase] of cases.entries()) {
      const res = createMockRes();
      await handler(
        {
          method: 'POST',
          headers: { 'x-forwarded-for': `10.0.0.${idx + 1}` },
          body: testCase.body,
        },
        res
      );
      expect(res.statusCode).toBe(400);
      expect((res.jsonBody as { error: string }).error).toContain(testCase.expectedError);
    }

    // Simulate @vercel/node getter throwing on malformed JSON
    const throwingReq = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.99' },
      get body() {
        throw new SyntaxError('Unexpected token');
      },
    };
    const badJsonRes = createMockRes();
    await handler(throwingReq, badJsonRes);
    expect(badJsonRes.statusCode).toBe(400);
    expect(badJsonRes.jsonBody).toEqual({ error: 'Invalid JSON payload.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects oversized payloads with 413 across content-length, body object, and stream', async () => {
    const handler = await loadHandler();

    const headerRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: {
          'x-forwarded-for': '10.0.1.1',
          'content-length': String(32 * 1024 + 1),
        },
        body: { url: 'https://example.com', description: 'Valid description' },
      },
      headerRes
    );
    expect(headerRes.statusCode).toBe(413);

    const objRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.1.2' },
        body: {
          url: 'https://example.com',
          description: 'x'.repeat(33 * 1024),
        },
      },
      objRes
    );
    expect(objRes.statusCode).toBe(413);

    async function* oversizedStream() {
      yield Buffer.from('{"description":"', 'utf8');
      yield Buffer.from('a'.repeat(33 * 1024), 'utf8');
      yield Buffer.from('"}', 'utf8');
    }
    const streamReq = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.1.3' },
      [Symbol.asyncIterator]: oversizedStream,
    };
    const streamRes = createMockRes();
    await handler(streamReq, streamRes);
    expect(streamRes.statusCode).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('silently swallows honeypot submissions with 201 { success: true, issueNumber: 0 }', async () => {
    const handler = await loadHandler();
    const res = createMockRes();

    await handler(
      {
        method: 'POST',
        headers: { origin: 'chrome-extension://abcdef', 'x-forwarded-for': '10.0.2.1' },
        body: {
          website: 'https://spam.example',
          description: 'short',
        },
      },
      res
    );

    expect(res.statusCode).toBe(201);
    expect(res.jsonBody).toEqual({ success: true, issueNumber: 0 });
    expect((res.jsonBody as { issueUrl?: string }).issueUrl).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates a formatted GitHub issue with escaped recentErrors and labels bug-report', async () => {
    const handler = await loadHandler();
    const res = createMockRes();

    await handler(
      {
        method: 'POST',
        headers: {
          origin: 'chrome-extension://abcdef',
          'x-forwarded-for': '10.0.3.1',
        },
        body: {
          url: 'https://directory.example.org/search?q=cardiology',
          description: 'Clicking Next page stalls on page 2\nMore details on line 2',
          extensionVersion: '1.0.0',
          userAgent: 'Mozilla/5.0 Chrome/130.0',
          website: '',
          recentErrors: [
            'Error with ```triple backticks``` and </details> tag',
            '[background] Failed to parse tab',
          ],
        },
      },
      res
    );

    expect(res.statusCode).toBe(201);
    expect(res.jsonBody).toEqual({
      success: true,
      issueNumber: 42,
      issueUrl: 'https://github.com/andre-fong/doctor-bulk-enrichment/issues/42',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [targetUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(targetUrl).toBe('https://api.github.com/repos/andre-fong/doctor-bulk-enrichment/issues');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer ghp_test_secret_token'
    );

    const payload = JSON.parse(String(init.body)) as {
      title: string;
      body: string;
      labels: string[];
    };
    expect(payload.labels).toEqual(['bug-report']);
    expect(payload.title).toBe('[Bug] directory.example.org: Clicking Next page stalls on page 2');
    expect(payload.body).toContain('### Page URL\nhttps://directory.example.org/search?q=cardiology');
    expect(payload.body).toContain('### Description / Steps to Reproduce\nClicking Next page stalls on page 2');
    expect(payload.body).toContain('- **Extension Version:** 1.0.0');
    expect(payload.body).toContain('- **Browser User Agent:** Mozilla/5.0 Chrome/130.0');
    expect(payload.body).toContain('### Recent Errors');
    expect(payload.body).toContain('<details>');
    expect(payload.body).toContain('<summary>Recent errors (2)</summary>');
    expect(payload.body).toContain('````text');
    expect(payload.body).toContain('<\\/details>');
  });

  it('uses GITHUB_REPO override and omits Recent Errors section when recentErrors is empty', async () => {
    process.env.GITHUB_REPO = 'custom-org/custom-repo';
    const handler = await loadHandler();
    const res = createMockRes();

    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.4.1' },
        body: {
          url: 'https://example.org/doctors',
          description: 'Pagination stops after page 1',
          recentErrors: [],
        },
      },
      res
    );

    expect(res.statusCode).toBe(201);
    const [targetUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(targetUrl).toBe('https://api.github.com/repos/custom-org/custom-repo/issues');
    const payload = JSON.parse(String(init.body)) as { body: string };
    expect(payload.body).not.toContain('### Recent Errors');
  });

  it('returns 500 when GITHUB_TOKEN is missing and 502 when GitHub API fails', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.GITHUB_TOKEN;
    const handler = await loadHandler();

    const missingTokenRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.5.1' },
        body: {
          url: 'https://example.org',
          description: 'Valid description text',
        },
      },
      missingTokenRes
    );
    expect(missingTokenRes.statusCode).toBe(500);
    expect(missingTokenRes.jsonBody).toEqual({
      error: 'Bug reporting is temporarily unavailable. Please try again later.',
    });

    process.env.GITHUB_TOKEN = 'ghp_secret_value';
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Internal Error' }),
    });

    const ghFailRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.0.5.2' },
        body: {
          url: 'https://example.org',
          description: 'Valid description text',
        },
      },
      ghFailRes
    );
    expect(ghFailRes.statusCode).toBe(502);
    expect(ghFailRes.jsonBody).toEqual({
      error: 'Failed to submit bug report. Please try again later.',
    });
    expect(errSpy).toHaveBeenCalled();
  });

  it('enforces a 5-per-15-min sliding-window IP rate limit with Retry-After and CORS headers', async () => {
    const handler = await loadHandler();

    for (let i = 0; i < 5; i++) {
      const res = createMockRes();
      await handler(
        {
          method: 'POST',
          headers: {
            origin: 'chrome-extension://abcdef',
            'x-forwarded-for': '203.0.113.10, 10.0.0.1',
          },
          body: {
            url: 'https://example.org',
            description: `Bug report attempt number ${i + 1}`,
          },
        },
        res
      );
      expect(res.statusCode).toBe(201);
    }

    // 6th request within window from same client IP should be rate limited
    const limitedRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: {
          origin: 'chrome-extension://abcdef',
          'x-forwarded-for': '203.0.113.10, 10.0.0.2',
        },
        body: {
          url: 'https://example.org',
          description: 'Bug report attempt number 6',
        },
      },
      limitedRes
    );

    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.jsonBody).toEqual({
      error: 'Too many bug reports submitted. Please try again later.',
    });
    expect(Number(limitedRes.getHeader('retry-after'))).toBeGreaterThan(0);
    expect(limitedRes.getHeader('access-control-allow-origin')).toBe('chrome-extension://abcdef');

    // Different IP should succeed
    const otherIpRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: {
          origin: 'chrome-extension://abcdef',
          'x-forwarded-for': '203.0.113.11',
        },
        body: {
          url: 'https://example.org',
          description: 'Different IP bug report',
        },
      },
      otherIpRes
    );
    expect(otherIpRes.statusCode).toBe(201);

    // Advance past 15-minute window
    vi.advanceTimersByTime(15 * 60 * 1000 + 1000);
    const afterWindowRes = createMockRes();
    await handler(
      {
        method: 'POST',
        headers: {
          origin: 'chrome-extension://abcdef',
          'x-forwarded-for': '203.0.113.10',
        },
        body: {
          url: 'https://example.org',
          description: 'After rate limit window expired',
        },
      },
      afterWindowRes
    );
    expect(afterWindowRes.statusCode).toBe(201);
  });
});
