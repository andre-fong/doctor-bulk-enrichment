import { describe, expect, it } from 'vitest';
import { detectBlockState } from '@/lib/resilience/block-detector';

function makeDoc(html: string, title = 'Directory'): Document {
  const doc = document.implementation.createHTMLDocument(title);
  doc.body.innerHTML = html;
  return doc;
}

describe('detectBlockState', () => {
  it('detects visible CAPTCHA iframes and widgets while ignoring hidden ones', () => {
    const visibleCaptcha = makeDoc(
      `<iframe src="about:blank?recaptcha=1"></iframe>`
    );
    expect(detectBlockState(visibleCaptcha, 'https://example.org')?.kind).toBe('captcha');

    const hiddenCaptcha = makeDoc(
      `<div class="g-recaptcha" style="display:none" data-sitekey="abc"></div><div>Results</div>`
    );
    expect(detectBlockState(hiddenCaptcha, 'https://example.org')).toBeNull();
  });

  it('detects 403/429 WAF block pages and unexpected login redirects', () => {
    const wafDoc = makeDoc('<h1>Access Denied</h1><p>403 Forbidden</p>', '403 Forbidden');
    expect(detectBlockState(wafDoc, 'https://example.org')?.kind).toBe('http_block');

    const loginDoc = makeDoc('<form><input type="password" name="pw" /></form>', 'Sign In');
    expect(detectBlockState(loginDoc, 'https://example.org/account/login')?.kind).toBe(
      'login_redirect'
    );
  });
});
