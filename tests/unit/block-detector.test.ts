import { describe, expect, it } from 'vitest';
import {
  detectBlockState,
  isDirectDetailLoadInvalid,
  isEmptyOrErrorDetailDocument,
} from '@/lib/resilience/block-detector';
import type { ExtractedDetailPayload } from '@/lib/types/messages';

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

function makeDetail(overrides: Partial<ExtractedDetailPayload> = {}): ExtractedDetailPayload {
  return {
    url: 'https://www.cpsbc.ca/directory/search-result/346560/Brosseuk%2CAlbert',
    headingName: 'Brosseuk, Albert Alexander',
    pairs: [{ label: 'Gender', value: 'Male', source: 'label' }],
    emails: [],
    phones: [],
    overrideValues: {},
    ...overrides,
  };
}

describe('isEmptyOrErrorDetailDocument & isDirectDetailLoadInvalid', () => {
  it('flags empty or error detail documents while keeping normal profiles clean', () => {
    const emptyDoc = makeDoc('');
    expect(isEmptyOrErrorDetailDocument(emptyDoc)).toBe(true);

    const noResultsDoc = makeDoc(
      'No results to display. <a href="/directory">Search again.</a>',
      ''
    );
    expect(isEmptyOrErrorDetailDocument(noResultsDoc)).toBe(true);

    const normalDoc = makeDoc(
      '<main><h1>Brosseuk, Albert Alexander</h1><div>Gender: Male</div><div>Specialty: Cardiology</div></main>',
      'Directory search profile'
    );
    expect(isEmptyOrErrorDetailDocument(normalDoc)).toBe(false);
  });

  it('identifies direct detail load failures requiring in-page click fallback without retrying auth/rate-limit blocks', () => {
    const requestedUrl = 'https://www.cpsbc.ca/directory/search-result/346560/Brosseuk%2CAlbert';
    const sourcePageUrl = 'https://www.cpsbc.ca/directory/search-result?pageNumber=2';

    // HTTP 400 (even if a heading exists) -> true
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({ httpStatus: 400, headingName: 'Bad Request' }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(true);

    // HTTP 200 completely empty detail -> true
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({
          httpStatus: 200,
          headingName: '',
          pairs: [],
          emails: [],
          phones: [],
          overrideValues: {},
        }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(true);

    // HTTP 200 with emptyOrErrorPage and heading only (no structured data) -> true
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({
          httpStatus: 200,
          emptyOrErrorPage: true,
          headingName: 'No results to display',
          pairs: [],
        }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(true);

    // HTTP 200 with emptyOrErrorPage AND structured data (e.g. short valid profile containing "Search again" link) -> false
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({
          httpStatus: 200,
          emptyOrErrorPage: true,
        }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(false);

    // Redirect back to exact sourcePageUrl -> true
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({ url: sourcePageUrl, pairs: [], headingName: 'Search results' }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(true);

    // Redirect to strict parent /directory with no structured data -> true
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({
          url: 'https://www.cpsbc.ca/directory',
          pairs: [],
          headingName: 'Directory',
        }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(true);

    // Canonical redirect /directory/search-result/346560/Brosseuk%2CAlbert -> /directory/search-result/346560 WITH structured data -> false
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({
          url: 'https://www.cpsbc.ca/directory/search-result/346560',
        }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(false);

    // Percent-encoding normalization /Brosseuk%2CAlbert -> /Brosseuk,Albert -> false
    expect(
      isDirectDetailLoadInvalid(
        makeDetail({
          url: 'https://www.cpsbc.ca/directory/search-result/346560/Brosseuk,Albert',
          pairs: [],
        }),
        requestedUrl,
        sourcePageUrl
      )
    ).toBe(false);

    // HTTP 401, 403, 429 (even with empty payload) -> false
    for (const status of [401, 403, 429]) {
      expect(
        isDirectDetailLoadInvalid(
          makeDetail({
            httpStatus: status,
            headingName: '',
            pairs: [],
            emails: [],
            phones: [],
            overrideValues: {},
          }),
          requestedUrl,
          sourcePageUrl
        )
      ).toBe(false);
    }
  });
});
