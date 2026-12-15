const DEFAULT_GITHUB_REPO = 'andre-fong/doctor-bulk-enrichment';
const MAX_BODY_BYTES = 32 * 1024;
const MIN_DESCRIPTION_LENGTH = 10;
const MAX_DESCRIPTION_LENGTH = 3000;
const MAX_URL_LENGTH = 500;
const MAX_VERSION_LENGTH = 50;
const MAX_USER_AGENT_LENGTH = 500;
const MAX_RECENT_ERRORS = 10;
const MAX_ERROR_ENTRY_LENGTH = 1000;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const EXTENSION_ORIGIN_RE = /^(chrome|moz)-extension:\/\/[a-zA-Z0-9-]+$/;
const GITHUB_REPO_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

const ipRateLimitMap = new Map();

function sendJson(res, status, payload) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (typeof res.status === 'function') {
    const statusResult = res.status(status);
    if (statusResult && typeof statusResult.json === 'function') {
      statusResult.json(payload);
      return;
    }
  }
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

function applyCors(req, res) {
  res.setHeader('Vary', 'Origin');

  const origin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) {
    return { allowed: true };
  }

  const rawAllowed = (process.env.ALLOWED_ORIGINS || '').trim();
  let isAllowed = false;
  let allowOriginHeader = origin;

  if (rawAllowed) {
    const allowedList = rawAllowed
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (allowedList.includes('*')) {
      isAllowed = true;
      allowOriginHeader = '*';
    } else if (allowedList.includes(origin)) {
      isAllowed = true;
      allowOriginHeader = origin;
    }
  } else if (EXTENSION_ORIGIN_RE.test(origin)) {
    isAllowed = true;
    allowOriginHeader = origin;
  }

  if (!isAllowed) {
    return { allowed: false };
  }

  res.setHeader('Access-Control-Allow-Origin', allowOriginHeader);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
  res.setHeader('Access-Control-Max-Age', '86400');

  return { allowed: true };
}

function getClientIp(req) {
  const rawForwarded = req.headers?.['x-forwarded-for'];
  const forwardedStr = Array.isArray(rawForwarded) ? rawForwarded[0] : rawForwarded;
  return (typeof forwardedStr === 'string' ? forwardedStr.split(',')[0]?.trim() : '') || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  if (ipRateLimitMap.size > 1000) {
    for (const [key, timestamps] of ipRateLimitMap.entries()) {
      const valid = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (valid.length === 0) {
        ipRateLimitMap.delete(key);
      } else {
        ipRateLimitMap.set(key, valid);
      }
    }
  }

  const recent = (ipRateLimitMap.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    ipRateLimitMap.set(ip, recent);
    const retryAfter = Math.max(1, Math.ceil((recent[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return { limited: true, retryAfter };
  }

  recent.push(now);
  ipRateLimitMap.set(ip, recent);
  return { limited: false, retryAfter: 0 };
}

async function readJsonBody(req) {
  const rawContentLength = req.headers?.['content-length'];
  const contentLengthStr = Array.isArray(rawContentLength) ? rawContentLength[0] : rawContentLength;
  if (typeof contentLengthStr === 'string' && contentLengthStr.trim() !== '') {
    const parsedLength = Number.parseInt(contentLengthStr, 10);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
      return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
    }
  }

  let rawBody;
  try {
    rawBody = req.body;
  } catch {
    return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
  }

  let parsed;
  if (rawBody !== undefined) {
    if (Buffer.isBuffer(rawBody)) {
      if (rawBody.byteLength > MAX_BODY_BYTES) {
        return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
      }
      try {
        parsed = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
      }
    } else if (typeof rawBody === 'string') {
      if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
        return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
      }
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
      }
    } else if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
      try {
        if (Buffer.byteLength(JSON.stringify(rawBody), 'utf8') > MAX_BODY_BYTES) {
          return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
        }
      } catch {
        return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
      }
      parsed = rawBody;
    } else {
      return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
    }
  } else if (req && typeof req[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    let totalBytes = 0;
    try {
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk)
          ? chunk
          : typeof chunk === 'string'
            ? Buffer.from(chunk, 'utf8')
            : Buffer.from(chunk);
        totalBytes += buf.byteLength;
        if (totalBytes > MAX_BODY_BYTES) {
          return { errorStatus: 413, errorMessage: 'Request payload is too large.' };
        }
        chunks.push(buf);
      }
      parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
    }
  } else {
    return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { errorStatus: 400, errorMessage: 'Invalid JSON payload.' };
  }

  return { body: parsed };
}

function sanitizeMetadataString(value, maxLength) {
  if (typeof value !== 'string') return 'Unknown';
  const cleaned = value.trim().replace(/[\r\n]+/g, ' ').slice(0, maxLength).trim();
  return cleaned || 'Unknown';
}

function wrapCodeBlock(text) {
  const escaped = text.replace(/<\/details>/gi, '<\\/details>');
  const backtickRuns = escaped.match(/`+/g) || [];
  const maxRun = backtickRuns.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(Math.max(3, maxRun + 1));
  return `${fence}text\n${escaped}\n${fence}`;
}

export default async function handler(req, res) {
  const cors = applyCors(req, res);
  if (!cors.allowed) {
    sendJson(res, 403, { error: 'Origin not allowed.' });
    return;
  }

  const method = (req.method || '').toUpperCase();
  if (method === 'OPTIONS') {
    if (typeof res.status === 'function') {
      res.status(204).end();
    } else {
      res.statusCode = 204;
      res.end();
    }
    return;
  }

  if (method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const rateLimit = checkRateLimit(getClientIp(req));
  if (rateLimit.limited) {
    res.setHeader('Retry-After', String(rateLimit.retryAfter));
    sendJson(res, 429, { error: 'Too many bug reports submitted. Please try again later.' });
    return;
  }

  const readResult = await readJsonBody(req);
  if (!readResult.body) {
    sendJson(res, readResult.errorStatus, { error: readResult.errorMessage });
    return;
  }

  const body = readResult.body;
  const hasHoneypot =
    typeof body.website === 'string' ? body.website.length > 0 : Boolean(body.website);
  if (hasHoneypot) {
    sendJson(res, 201, { success: true, issueNumber: 0 });
    return;
  }

  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length < MIN_DESCRIPTION_LENGTH) {
    sendJson(res, 400, { error: 'Description must be at least 10 characters.' });
    return;
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    sendJson(res, 400, { error: 'Description must be 3000 characters or fewer.' });
    return;
  }

  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (!url) {
    sendJson(res, 400, { error: 'Page URL is required.' });
    return;
  }
  if (url.length > MAX_URL_LENGTH) {
    sendJson(res, 400, { error: 'Page URL must be 500 characters or fewer.' });
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    sendJson(res, 400, { error: 'Page URL must be a valid HTTP or HTTPS URL.' });
    return;
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    sendJson(res, 400, { error: 'Page URL must be a valid HTTP or HTTPS URL.' });
    return;
  }

  const extensionVersion = sanitizeMetadataString(body.extensionVersion, MAX_VERSION_LENGTH);
  const userAgent = sanitizeMetadataString(body.userAgent, MAX_USER_AGENT_LENGTH);
  const recentErrors = Array.isArray(body.recentErrors)
    ? body.recentErrors
        .slice(-MAX_RECENT_ERRORS)
        .map((entry) => (typeof entry === 'string' ? entry.trim().slice(0, MAX_ERROR_ENTRY_LENGTH) : ''))
        .filter(Boolean)
    : [];

  const token = (process.env.GITHUB_TOKEN || '').trim();
  const repo = (process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  if (!token || !GITHUB_REPO_RE.test(repo)) {
    console.error('Bug report endpoint is missing valid GITHUB_TOKEN or GITHUB_REPO configuration.');
    sendJson(res, 500, {
      error: 'Bug reporting is temporarily unavailable. Please try again later.',
    });
    return;
  }

  const firstLine = (description.split(/\r?\n/).find((line) => line.trim()) || description)
    .trim()
    .replace(/\s+/g, ' ');
  const snippet = firstLine.length > 60 ? `${firstLine.slice(0, 57)}...` : firstLine;
  const title = `[Bug] ${parsedUrl.hostname}: ${snippet}`;

  const sections = [
    `### Page URL\n${parsedUrl.toString()}`,
    `### Description / Steps to Reproduce\n${description}`,
    `### Environment\n- **Extension Version:** ${extensionVersion}\n- **Browser User Agent:** ${userAgent}`,
  ];

  if (recentErrors.length > 0) {
    sections.push(
      `### Recent Errors\n<details>\n<summary>Recent errors (${recentErrors.length})</summary>\n\n${wrapCodeBlock(
        recentErrors.join('\n')
      )}\n\n</details>`
    );
  }

  const issueBody = sections.join('\n\n');

  let ghRes;
  try {
    ghRes = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'doctor-bulk-enrichment-bug-reporter',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        title,
        body: issueBody,
        labels: ['bug-report'],
      }),
    });
  } catch (err) {
    console.error('GitHub issue creation request failed:', err instanceof Error ? err.message : 'network error');
    sendJson(res, 502, { error: 'Failed to submit bug report. Please try again later.' });
    return;
  }

  if (!ghRes.ok) {
    console.error(`GitHub issue creation returned HTTP ${ghRes.status}`);
    sendJson(res, 502, { error: 'Failed to submit bug report. Please try again later.' });
    return;
  }

  let ghData;
  try {
    ghData = await ghRes.json();
  } catch {
    ghData = null;
  }

  const issueNumber = typeof ghData?.number === 'number' ? ghData.number : 0;
  const issueUrl =
    typeof ghData?.html_url === 'string' && ghData.html_url.startsWith('https://github.com/')
      ? ghData.html_url
      : undefined;

  sendJson(res, 201, issueUrl ? { success: true, issueNumber, issueUrl } : { success: true, issueNumber });
}
