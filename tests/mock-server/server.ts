import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { renderHtmlShell } from './data';
import { renderMockTableList, renderMockTableProfile } from './sites/01-table-multitab';
import { renderMockModalList } from './sites/02-ul-modal';
import { renderMockSpaPage } from './sites/03-spa-cards';
import {
  renderMockMultilingualList,
  renderMockMultilingualProfile,
} from './sites/04-multilingual';
import {
  renderMockPostbackDetail,
  renderMockPostbackList,
} from './sites/05-postback-newtab';
import {
  renderMockAmbiguousDoc,
  renderMockAmbiguousList,
} from './sites/06-ambiguous';
import {
  renderMockCpsoDetail,
  renderMockCpsoList,
} from './sites/07-cpso-reset';
import {
  renderMockCpsbcDetail,
  renderMockCpsbcList,
  renderMockCpsbcRejected,
} from './sites/08-cpsbc-referer';

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

export async function startMockServer(port = 0): Promise<{
  server: http.Server;
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const cpsbcStats = {
    rejectedNoReferer: 0,
    acceptedWithReferer: 0,
    page1Loads: 0,
    page2Loads: 0,
  };

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = reqUrl.pathname;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');

    if (path === '/') {
      res.end(
        renderHtmlShell(
          'Mock Medical Directories Index',
          `
          <main>
            <h1>Mock Medical Directories (Proposal 1A Harness)</h1>
            <ul>
              <li><a href="/mock-table">Mock 1: Paginated HTML Table + Multi-Tab Detail Pages</a></li>
              <li><a href="/mock-modal">Mock 2: UL List + In-Page Modals + Icon Contacts</a></li>
              <li><a href="/mock-spa">Mock 3: Hash-Routed SPA Card Grid + Load More</a></li>
              <li><a href="/mock-multilingual">Mock 4: Multilingual German &amp; Nordic Diacritics</a></li>
              <li><a href="/mock-postback">Mock 5: Full-Page Form Postback + JS window.open Tab</a></li>
              <li><a href="/mock-postback?captchaOnPage=2">Mock 5b: Postback + Simulated CAPTCHA on Page 2</a></li>
              <li><a href="/mock-ambiguous">Mock 6: Ambiguous Markup (Tier 2 Picker Target)</a></li>
            </ul>
          </main>
          `
        )
      );
      return;
    }

    if (path === '/mock-table') {
      const page = Number(reqUrl.searchParams.get('page') ?? '1') || 1;
      res.end(renderMockTableList(page));
      return;
    }

    if (path.startsWith('/mock-table/profile/')) {
      const id = path.replace('/mock-table/profile/', '');
      res.end(renderMockTableProfile(id));
      return;
    }

    if (path === '/mock-modal') {
      const page = Number(reqUrl.searchParams.get('page') ?? '1') || 1;
      res.end(renderMockModalList(page));
      return;
    }

    if (path === '/mock-spa') {
      res.end(renderMockSpaPage());
      return;
    }

    if (path === '/mock-multilingual') {
      const page = Number(reqUrl.searchParams.get('page') ?? '1') || 1;
      res.end(renderMockMultilingualList(page));
      return;
    }

    if (path.startsWith('/mock-multilingual/profile/')) {
      const id = path.replace('/mock-multilingual/profile/', '');
      res.end(renderMockMultilingualProfile(id));
      return;
    }

    if (path === '/mock-postback') {
      let page = Number(reqUrl.searchParams.get('page') ?? '1') || 1;
      if (req.method === 'POST') {
        const body = await readBody(req);
        const params = new URLSearchParams(body);
        page = Number(params.get('page') ?? page) || 1;
      }
      const captchaParam = reqUrl.searchParams.get('captchaOnPage');
      const captchaOnPage = captchaParam ? Number(captchaParam) : undefined;
      res.end(renderMockPostbackList(page, captchaOnPage));
      return;
    }

    if (path.startsWith('/mock-postback/detail/')) {
      const id = path.replace('/mock-postback/detail/', '');
      res.end(renderMockPostbackDetail(id));
      return;
    }

    if (path === '/mock-ambiguous') {
      const page = Number(reqUrl.searchParams.get('p') ?? '1') || 1;
      res.end(renderMockAmbiguousList(page));
      return;
    }

    if (path.startsWith('/mock-ambiguous/doc/')) {
      const id = path.replace('/mock-ambiguous/doc/', '');
      res.end(renderMockAmbiguousDoc(id));
      return;
    }

    if (path === '/mock-cpso') {
      res.setHeader('Cache-Control', 'no-store');
      const noNumeric = reqUrl.searchParams.get('noNumeric') === '1';
      const totalPages = Number(reqUrl.searchParams.get('pages') ?? '5') || 5;
      const loadDelayMs = Number(reqUrl.searchParams.get('loadDelayMs') ?? '700');
      const pageDelayMs = Number(reqUrl.searchParams.get('pageDelayMs') ?? '450');
      res.end(
        renderMockCpsoList({
          noNumeric,
          totalPages,
          loadDelayMs: Number.isFinite(loadDelayMs) ? loadDelayMs : 700,
          pageDelayMs: Number.isFinite(pageDelayMs) ? pageDelayMs : 450,
        })
      );
      return;
    }

    if (path.startsWith('/mock-cpso/detail/')) {
      const id = path.replace('/mock-cpso/detail/', '');
      const slowMs = Number(reqUrl.searchParams.get('slowMs') ?? '0');
      if (slowMs > 0) {
        await new Promise((r) => setTimeout(r, slowMs));
      }
      res.end(renderMockCpsoDetail(id));
      return;
    }

    if (path === '/mock-cpsbc/reset') {
      cpsbcStats.rejectedNoReferer = 0;
      cpsbcStats.acceptedWithReferer = 0;
      cpsbcStats.page1Loads = 0;
      cpsbcStats.page2Loads = 0;
      res.end('ok');
      return;
    }

    if (path === '/mock-cpsbc/stats') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(cpsbcStats));
      return;
    }

    if (path === '/mock-cpsbc/search-result') {
      res.setHeader('Cache-Control', 'no-store');
      const page = Number(reqUrl.searchParams.get('pageNumber') ?? '1') || 1;
      if (page === 1) {
        cpsbcStats.page1Loads += 1;
      } else if (page === 2) {
        cpsbcStats.page2Loads += 1;
      }
      res.end(renderMockCpsbcList(page));
      return;
    }

    if (path.startsWith('/mock-cpsbc/search-result/')) {
      res.setHeader('Cache-Control', 'no-store');
      const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
      const secFetchSite =
        typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'] : '';
      const hasValidReferer =
        referer.startsWith('http://127.0.0.1') &&
        referer.includes('/mock-cpsbc/search-result') &&
        secFetchSite === 'same-origin';

      if (!hasValidReferer) {
        cpsbcStats.rejectedNoReferer += 1;
        res.statusCode = 400;
        res.end(renderMockCpsbcRejected());
        return;
      }

      cpsbcStats.acceptedWithReferer += 1;
      const id = path.replace('/mock-cpsbc/search-result/', '').split('/')[0] ?? '';
      res.end(renderMockCpsbcDetail(id));
      return;
    }

    res.statusCode = 404;
    res.end(renderHtmlShell('404', '<main><h1>404 Not Found</h1></main>'));
  });

  await new Promise<void>((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const baseUrl = `http://127.0.0.1:${actualPort}`;

  return {
    server,
    baseUrl,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? '4173');
  startMockServer(port).then(({ baseUrl }) => {
    console.log(`Mock medical directories running at ${baseUrl}`);
    console.log(`  1. Table + Multi-Tab : ${baseUrl}/mock-table`);
    console.log(`  2. UL + Modal        : ${baseUrl}/mock-modal`);
    console.log(`  3. Hash SPA Cards    : ${baseUrl}/mock-spa`);
    console.log(`  4. Multilingual      : ${baseUrl}/mock-multilingual`);
    console.log(`  5. Postback + NewTab : ${baseUrl}/mock-postback`);
    console.log(`  6. Ambiguous (Tier2) : ${baseUrl}/mock-ambiguous`);
  });
}
