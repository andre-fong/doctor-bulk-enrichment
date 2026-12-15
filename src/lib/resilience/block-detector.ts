import { extractCleanText, isElementVisible } from '../dom/traverse';
import type { PauseReason } from '../types/job';
import type { ExtractedDetailPayload } from '../types/messages';

const CAPTCHA_WIDGET_SELECTORS = [
  'iframe[src*="recaptcha" i]',
  'iframe[src*="hcaptcha" i]',
  'iframe[src*="challenges.cloudflare.com" i]',
  'iframe[src*="turnstile" i]',
  'iframe[src*="arkoselabs" i]',
  'iframe[src*="geetest" i]',
  'iframe[src*="datadome" i]',
  '.g-recaptcha',
  '.h-captcha',
  '.cf-turnstile',
  '#challenge-running',
  '#challenge-stage',
  '[data-sitekey]',
  '[data-captcha-block="true"]',
].join(', ');

const BLOCK_TITLE_RE =
  /\b(403\s+forbidden|429\s+too\s+many\s+requests|access\s+denied|just\s+a\s+moment|attention\s+required|verify\s+you\s+are\s+human|robot\s+or\s+human|security\s+check|bot\s+check)\b/i;

const BLOCK_BODY_RE =
  /\b(403\s+forbidden|429\s+too\s+many\s+requests|rate\s+limit\s+exceeded|too\s+many\s+requests|access\s+to\s+this\s+page\s+has\s+been\s+denied|please\s+complete\s+the\s+security\s+check|verify\s+you\s+are\s+human|checking\s+your\s+browser\s+before\s+accessing|enable\s+javascript\s+and\s+cookies\s+to\s+continue)\b/i;

const LOGIN_URL_RE = /\/(login|signin|sign-in|log-in|sso|auth\/login|account\/login)\b/i;

export function detectBlockState(doc: Document, url: string): PauseReason | null {
  const now = new Date().toISOString();

  // 1. Visible CAPTCHA widgets or explicit captcha block markers
  const widgets = doc.querySelectorAll(CAPTCHA_WIDGET_SELECTORS);
  for (const widget of widgets) {
    const explicitBlock = widget.getAttribute('data-captcha-block') === 'true';
    if (explicitBlock || isElementVisible(widget)) {
      return {
        kind: 'captcha',
        message: 'CAPTCHA or anti-bot verification detected. Please solve it in the browser tab, then click Resume.',
        url,
        detectedAt: now,
      };
    }
  }

  // 2. HTTP 403 / 429 / WAF challenge pages
  const title = doc.title ?? '';
  const bodyText = doc.body ? extractCleanText(doc.body) : '';
  const headingText = Array.from(doc.querySelectorAll('h1, h2'))
    .map((h) => extractCleanText(h))
    .join(' ');

  if (BLOCK_TITLE_RE.test(title) || BLOCK_TITLE_RE.test(headingText)) {
    return {
      kind: 'http_block',
      message: `Access block or rate-limit page detected (${title || headingText}). Please resolve in the browser tab, then click Resume.`,
      url,
      detectedAt: now,
    };
  }

  if (bodyText.length < 4000 && BLOCK_BODY_RE.test(bodyText)) {
    return {
      kind: 'http_block',
      message: 'Rate limit or WAF security check detected on the page. Please verify in the browser tab, then click Resume.',
      url,
      detectedAt: now,
    };
  }

  // 3. Unexpected login redirect
  if (LOGIN_URL_RE.test(url)) {
    const pwdInput = doc.querySelector('input[type="password"]');
    if (pwdInput && isElementVisible(pwdInput)) {
      return {
        kind: 'login_redirect',
        message: 'Directory redirected to a login screen. Sign in manually if needed, then click Resume.',
        url,
        detectedAt: now,
      };
    }
  }

  return null;
}

const AUTH_OR_RATE_LIMIT_STATUSES = new Set([401, 403, 407, 429, 451]);

const EMPTY_OR_ERROR_DETAIL_RE =
  /\b(no\s+results?\s+(?:to\s+display|found)|no\s+records?\s+found|search\s+again|page\s+not\s+found|profile\s+not\s+found|record\s+not\s+found|session\s+(?:has\s+)?expired|invalid\s+request|direct\s+access\s+(?:is\s+)?(?:not\s+allowed|denied|forbidden))\b/i;

export function isEmptyOrErrorDetailDocument(doc: Document): boolean {
  const bodyText = doc.body ? extractCleanText(doc.body) : '';
  if (!bodyText) return true;
  return bodyText.length < 1500 && EMPTY_OR_ERROR_DETAIL_RE.test(bodyText);
}

export function isDirectDetailLoadInvalid(
  detail: ExtractedDetailPayload,
  requestedUrl: string,
  sourcePageUrl: string
): boolean {
  if (typeof detail.httpStatus === 'number') {
    if (AUTH_OR_RATE_LIMIT_STATUSES.has(detail.httpStatus)) {
      return false;
    }
    if (detail.httpStatus >= 400) {
      return true;
    }
  }

  const hasStructuredData =
    detail.pairs.length > 0 ||
    detail.emails.length > 0 ||
    detail.phones.length > 0 ||
    Object.keys(detail.overrideValues).length > 0;
  const hasHeading = detail.headingName.trim().length > 0;

  if (!hasStructuredData && !hasHeading) {
    return true;
  }

  if (detail.emptyOrErrorPage && !hasStructuredData) {
    return true;
  }

  if (detail.url && requestedUrl) {
    try {
      const actual = new URL(detail.url);
      const requested = new URL(requestedUrl);
      const actualPath = actual.pathname.replace(/\/+$/, '') || '/';
      const requestedPath = requested.pathname.replace(/\/+$/, '') || '/';
      if (actual.origin !== requested.origin || actualPath !== requestedPath) {
        if (sourcePageUrl) {
          const source = new URL(sourcePageUrl);
          const sourcePath = source.pathname.replace(/\/+$/, '') || '/';
          if (
            actual.origin === source.origin &&
            actualPath === sourcePath &&
            actual.search === source.search
          ) {
            return true;
          }
        }
        if (
          actual.origin === requested.origin &&
          (actualPath === '/' || requestedPath.startsWith(`${actualPath}/`)) &&
          (!hasStructuredData || detail.emptyOrErrorPage)
        ) {
          return true;
        }
      }
    } catch {
      // ignore malformed URLs
    }
  }

  return false;
}
