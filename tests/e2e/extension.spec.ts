import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { BUG_REPORT_ENDPOINT } from '../../src/lib/config/bug-report';
import { startMockServer } from '../mock-server/server';

const EXTENSION_PATH = path.resolve(process.cwd(), '.output/chrome-mv3');

function parseRfc4180Csv(rawWithBom: string): { hasBom: boolean; headers: string[]; rows: Record<string, string>[] } {
  const hasBom = rawWithBom.startsWith('\uFEFF');
  const raw = hasBom ? rawWithBom.slice(1) : rawWithBom;
  const parsed: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && raw[i + 1] === '\n') {
      row.push(cell);
      parsed.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n') {
      row.push(cell);
      parsed.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    parsed.push(row);
  }

  const headers = parsed[0] ?? [];
  const rows = parsed.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
  return { hasBom, headers, rows };
}

async function launchWithExtension(): Promise<{
  context: BrowserContext;
  extensionId: string;
  cleanup: () => Promise<void>;
}> {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mde-e2e-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) {
    sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  }
  const extensionId = new URL(sw.url()).host;

  return {
    context,
    extensionId,
    cleanup: async () => {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    },
  };
}

async function openMockAndPanel(
  context: BrowserContext,
  extensionId: string,
  targetUrl: string
): Promise<{ mockPage: Page; panelPage: Page }> {
  const mockPage = await context.newPage();
  await mockPage.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await mockPage.waitForTimeout(300);

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');

  const tabId = await sw.evaluate(async (url) => {
    const cr = (globalThis as unknown as {
      chrome: { tabs: { query: (q: object) => Promise<Array<{ id?: number; url?: string }>> } };
    }).chrome;
    const tabs = await cr.tabs.query({});
    const match = tabs.find((t) => t.url === url);
    return match?.id ?? null;
  }, mockPage.url());

  expect(tabId).not.toBeNull();

  const panelPage = await context.newPage();
  await panelPage.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  return { mockPage, panelPage };
}

async function configureFastDelays(panelPage: Page, maxPages: number): Promise<void> {
  await panelPage.getByTestId('max-pages-input').fill(String(maxPages));
  await panelPage.getByTestId('open-settings-btn').click();
  await panelPage.getByTestId('min-delay-input').fill('30');
  await panelPage.getByTestId('max-delay-input').fill('60');
  await panelPage.getByTestId('save-settings-btn').click();
}

async function exportAndReadCsv(panelPage: Page) {
  const [download] = await Promise.all([
    panelPage.waitForEvent('download'),
    panelPage.getByTestId('export-csv-btn').click(),
  ]);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const content = fs.readFileSync(filePath!, 'utf8');
  return parseRfc4180Csv(content);
}

let baseUrl = '';
let closeServer: () => Promise<void>;

test.beforeAll(async () => {
  const srv = await startMockServer(0);
  baseUrl = srv.baseUrl;
  closeServer = srv.close;
});

test.afterAll(async () => {
  if (closeServer) await closeServer();
});

test('Mock 1: Paginated table + background <a href> multi-tab detail + summary merge + Max Pages cap', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-table`);
    await expect(panelPage.getByTestId('detection-badge')).toContainText('3 doctors found');

    await configureFastDelays(panelPage, 2); // 3 pages exist, cap at 2 -> 6 doctors
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('6');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.hasBom).toBe(true);
    expect(csv.rows).toHaveLength(6);

    const alice = csv.rows.find((r) => r.Name === 'Dr. Alice Chen');
    expect(alice).toBeDefined();
    expect(alice!.Specialty).toBe('Cardiology');
    expect(alice!['Sub-specialty']).toBe('Echocardiography');
    expect(alice!.Sex).toBe('Female'); // summary-only column merged
    expect(alice!['Location of medical degree']).toBe('University of Toronto'); // hidden tab 2
    expect(alice!['Date of medical degree']).toBe('2006');
    expect(alice!['Date of license']).toBe('2008-07-01'); // lazy-clicked tab 3
    expect(alice!['Unmapped Fields (JSON)']).toContain('CPSO-10101');
  } finally {
    await cleanup();
  }
});

test('Mock 2: <ul> directory + in-page modals + icon contacts + fax exclusion', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-modal`);
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found');

    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('page-progress')).toContainText('/ 2', { timeout: 15000 });
    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('4');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows).toHaveLength(4);
    const olivia = csv.rows.find((r) => r.Name === 'Dr. Olivia Grant')!;
    expect(olivia['Phone number']).toBe('416-555-2001');
    expect(olivia['Phone number']).not.toContain('416-555-2991');
    expect(olivia['Unmapped Fields (JSON)']).toContain('416-555-2991');
    expect(olivia.Email).toBe('ogrant@stjoes.ca');
    expect(olivia['Location of medical degree']).toBe('University of Ottawa');
    expect(olivia['Date of medical degree']).toBe('2010');
  } finally {
    await cleanup();
  }
});

test('Mock 3: Hash-routed SPA card grid + spinner + Back to Results + Load More', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-spa`);
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found');

    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('page-progress')).toContainText('/ 2', { timeout: 15000 });
    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('4');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows).toHaveLength(4);
    expect(csv.rows.map((r) => r.Name)).toEqual([
      'Dr. Liam Vance',
      'Dr. Chloe Bennett',
      'Dr. Mateo Silva',
      'Dr. Grace Lin',
    ]);
  } finally {
    await cleanup();
  }
});

test('Mock 4: Multilingual German & Nordic directory + diacritics + non-guessing dates', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-multilingual`
    );
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found');

    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('page-progress')).toContainText('/ 2', { timeout: 15000 });
    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('4');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.hasBom).toBe(true);
    expect(csv.rows).toHaveLength(4);

    const jurgen = csv.rows.find((r) => r.Name === 'Dr. Jürgen Müller')!;
    expect(jurgen.Specialty).toBe('Kardiologie');
    expect(jurgen.Sex).toBe('Male');
    expect(jurgen.DOB).toBe('05/04/2018'); // strictly verbatim ambiguous date
    expect(jurgen['Date of license']).toBe('2016-04-15'); // unambiguous German named month -> ISO

    const mikko = csv.rows.find((r) => r.Name === 'Dr. Mikko Järvinen')!;
    expect(mikko.Specialty).toContain('Céline Lefèvre');
    expect(mikko['Date of license']).toBe('2019-04-15');

    expect(csv.rows.some((r) => r.Name === 'Dr. Mette Sørensen')).toBe(true);
    expect(csv.rows.some((r) => r.Name === 'Dr. Åsa Åström')).toBe(true);
  } finally {
    await cleanup();
  }
});

test('Mock 5: Full-page POST postback + JS window.open tabs + CAPTCHA pause & resume', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { mockPage, panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-postback?captchaOnPage=2`
    );
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found');

    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    // Page 1 extracts via window.open, advances via POST to page 2, then hits CAPTCHA and pauses
    await expect(panelPage.getByTestId('blocked-banner')).toBeVisible({ timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('2');

    // User solves CAPTCHA on mock tab, then clicks Resume in side panel
    await mockPage.locator('#solve-captcha-btn').click();
    await panelPage.getByTestId('blocked-resume-btn').click();

    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('4');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows).toHaveLength(4);
    expect(csv.rows.map((r) => r.Name)).toEqual([
      'Dr. Victor Sterling',
      'Dr. Amanda Nguyen',
      'Dr. Samuel Carter',
      'Dr. Rachel Foster',
    ]);
  } finally {
    await cleanup();
  }
});

test('Pause removes Export CSV button, allows delay edits, and resumes cleanly', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-table`);
    await expect(panelPage.getByTestId('detection-badge')).toContainText('3 doctors found');

    await panelPage.getByTestId('max-pages-input').fill('2');
    await panelPage.getByTestId('open-settings-btn').click();
    await panelPage.getByTestId('min-delay-input').fill('450');
    await panelPage.getByTestId('max-delay-input').fill('550');
    await panelPage.getByTestId('save-settings-btn').click();
    await panelPage.getByTestId('start-btn').click();

    // Wait until at least 1 record is extracted, then pause
    await expect(panelPage.getByTestId('stat-extracted')).not.toHaveText('0', { timeout: 15000 });
    await panelPage.getByTestId('pause-btn').click();
    await expect(panelPage.getByTestId('job-phase')).toContainText('PAUSED_USER');
    await expect(panelPage.getByTestId('export-csv-btn')).toHaveCount(0);

    // Resume to completion
    await panelPage.getByTestId('paused-settings-btn').click();
    await panelPage.getByTestId('min-delay-input').fill('30');
    await panelPage.getByTestId('max-delay-input').fill('60');
    await panelPage.getByTestId('save-settings-btn').click();
    await panelPage.getByTestId('resume-btn').click();

    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('6');
  } finally {
    await cleanup();
  }
});

test('Accurate detected page total with All Pages, Stop from paused -> partial CSV, and Clear modal confirmation', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-table`);
    await expect(panelPage.getByTestId('detection-badge')).toContainText('3 doctors found');

    await panelPage.getByTestId('all-pages-checkbox').check();
    await panelPage.getByTestId('open-settings-btn').click();
    await panelPage.getByTestId('min-delay-input').fill('450');
    await panelPage.getByTestId('max-delay-input').fill('550');
    await panelPage.getByTestId('save-settings-btn').click();
    await panelPage.getByTestId('start-btn').click();

    // Even with All pages checked (cap 100), page progress denominator uses detected 3 pages
    await expect(panelPage.getByTestId('page-progress')).toContainText('/ 3', { timeout: 15000 });
    await expect(panelPage.getByTestId('stat-extracted')).not.toHaveText('0', { timeout: 15000 });

    await panelPage.getByTestId('pause-btn').click();
    await expect(panelPage.getByTestId('job-phase')).toContainText('PAUSED_USER');
    await expect(panelPage.getByTestId('export-csv-btn')).toHaveCount(0);

    // Stop & finish navigates to CompletedView where partial CSV export + Clear modal live
    await panelPage.getByTestId('stop-btn').click();
    await expect(panelPage.getByTestId('job-phase')).toContainText('STOPPED');

    const partialCsv = await exportAndReadCsv(panelPage);
    expect(partialCsv.hasBom).toBe(true);
    expect(partialCsv.rows.length).toBeGreaterThanOrEqual(1);
    expect(partialCsv.rows.length).toBeLessThan(9);

    // Clear opens confirmation modal popup; Cancel preserves records, Clear all clears session
    await panelPage.getByTestId('clear-session-btn').click();
    await expect(panelPage.getByTestId('clear-confirm-dialog')).toBeVisible();
    await panelPage.getByTestId('cancel-clear-btn').click();
    await expect(panelPage.getByTestId('clear-confirm-dialog')).toBeHidden();
    await expect(panelPage.getByTestId('export-csv-btn')).toBeVisible();

    await panelPage.getByTestId('clear-session-btn').click();
    await expect(panelPage.getByTestId('clear-confirm-dialog')).toBeVisible();
    await panelPage.getByTestId('confirm-clear-btn').click();
    await expect(panelPage.getByTestId('start-btn')).toBeVisible();
  } finally {
    await cleanup();
  }
});

test('Last-page transition does not flicker progress bar to 100% and Pause -> Stop exits in one click during navigation', async () => {
  test.setTimeout(60000);
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { mockPage, panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-cpso?pages=3&loadDelayMs=300&pageDelayMs=250`
    );
    await expect(mockPage.locator('#physicianTable tbody tr')).toHaveCount(2, { timeout: 10000 });
    await panelPage.reload();
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found', {
      timeout: 10000,
    });

    await configureFastDelays(panelPage, 3);

    // Observe all progressbar values while total extracted < 6
    await panelPage.evaluate(() => {
      const w = window as unknown as { __earlyProgressValues?: number[] };
      w.__earlyProgressValues = [];
      const record = () => {
        const bar = document.querySelector('[role="progressbar"]');
        const extracted = Number(document.querySelector('[data-testid="stat-extracted"]')?.textContent ?? '0');
        const val = bar?.getAttribute('aria-valuenow');
        if (typeof val === 'string' && val.length > 0 && extracted < 6) {
          w.__earlyProgressValues!.push(Number(val));
        }
      };
      const obs = new MutationObserver(record);
      obs.observe(document.body, { childList: true, subtree: true, attributes: true });
    });

    await panelPage.getByTestId('start-btn').click();
    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 35000 });

    const earlyValues = await panelPage.evaluate(() => {
      return (window as unknown as { __earlyProgressValues?: number[] }).__earlyProgressValues ?? [];
    });
    expect(earlyValues.length).toBeGreaterThan(0);
    expect(Math.max(...earlyValues)).toBeLessThan(100);

    // Now test Pause -> single-click Stop & finish on a fresh run while detail extraction is mid-flight
    await panelPage.getByTestId('clear-session-btn').click();
    await panelPage.getByTestId('confirm-clear-btn').click();
    await expect(panelPage.getByTestId('start-btn')).toBeVisible();

    await panelPage.getByTestId('open-settings-btn').click();
    await panelPage.getByTestId('min-delay-input').fill('350');
    await panelPage.getByTestId('max-delay-input').fill('450');
    await panelPage.getByTestId('save-settings-btn').click();
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('stat-extracted')).not.toHaveText('0', { timeout: 15000 });
    await panelPage.getByTestId('pause-btn').click();
    await expect(panelPage.getByTestId('job-phase')).toContainText('PAUSED_USER');

    // Wait briefly to ensure background loop does not overwrite PAUSED_USER, then click Stop once
    await panelPage.waitForTimeout(450);
    await expect(panelPage.getByTestId('job-phase')).toContainText('PAUSED_USER');
    await panelPage.getByTestId('stop-btn').click();
    await expect(panelPage.getByTestId('job-phase')).toContainText('STOPPED');
    await expect(panelPage.getByTestId('export-csv-btn')).toBeVisible();
  } finally {
    await cleanup();
  }
});

test('Tier 2 Visual Picker, Site Profile persistence, JSON export, and profile-driven extraction', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { mockPage, panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-ambiguous`
    );
    await expect(panelPage.getByTestId('detection-badge')).toBeVisible();

    await panelPage.getByTestId('pick-list-btn').click();

    // Wait for Shadow DOM picker panel inside mockPage
    const pickerHost = mockPage.locator('#mde-picker-host');
    await expect(pickerHost).toBeAttached();

    // Step 1 & 2: Click 1st and 2nd .x-box items
    await mockPage.locator('.x-box').nth(0).click();
    await mockPage.locator('.x-box').nth(1).click();

    // Step 3: Click .x-go trigger inside first item
    await mockPage.locator('.x-box .x-go').nth(0).click();

    // Step 4: Click .x-fwd Next link
    await mockPage.locator('.x-fwd').click();

    // Step 5: Click Save Profile button inside Shadow DOM
    await mockPage.evaluate(() => {
      const host = document.getElementById('mde-picker-host');
      const btns = host?.shadowRoot?.querySelectorAll('button') ?? [];
      for (const b of btns) {
        if (b.textContent?.includes('Save Profile')) {
          b.click();
          break;
        }
      }
    });

    // Open Settings to verify saved profile + JSON export
    await panelPage.getByTestId('open-settings-btn').click();
    await expect(panelPage.getByTestId('profiles-list')).toContainText('127.0.0.1');

    const [jsonDownload] = await Promise.all([
      panelPage.waitForEvent('download'),
      panelPage.getByTestId('export-profiles-btn').click(),
    ]);
    const jsonPath = await jsonDownload.path();
    const exportedProfiles = JSON.parse(fs.readFileSync(jsonPath!, 'utf8')) as Array<{ itemSelector: string }>;
    expect(exportedProfiles).toHaveLength(1);
    expect(exportedProfiles[0].itemSelector).toContain('x-box');

    // Return to Setup and run extraction using the newly created Site Profile
    await panelPage.getByTestId('settings-back-btn').click();
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found in Site Profile');
    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('page-progress')).toContainText('/ 2', { timeout: 15000 });
    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 25000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('3');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows.map((r) => r.Name)).toEqual([
      'Dr. Helena Vance',
      'Dr. Jonas Bergstrom',
      'Dr. Chiara Conti',
    ]);
  } finally {
    await cleanup();
  }
});

test('Mock 7a: CPSO-style same-tab JS links + reset-to-page-1 on back + async spinner + slow detail click across 5 pages', async () => {
  test.setTimeout(60000);
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { mockPage, panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-cpso`
    );
    // Wait for initial async spinner to finish rendering Page 1
    await expect(mockPage.locator('#physicianTable tbody tr')).toHaveCount(2, { timeout: 10000 });
    await panelPage.reload();
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found', {
      timeout: 10000,
    });

    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 50000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('10');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows).toHaveLength(10);
    expect(csv.rows.map((r) => r.Name)).toEqual([
      'Dr. Clara Henderson',
      'Dr. Benjamin Patel',
      'Dr. Christie Lee',
      'Dr. David Okafor',
      'Dr. Evelyn Park',
      'Dr. Farid Haddad',
      'Dr. Hannah Brooks',
      'Dr. Isaac Tremblay',
      'Dr. Julia Morales',
      'Dr. Kevin Singh',
    ]);

    const christie = csv.rows.find((r) => r.Name === 'Dr. Christie Lee')!;
    expect(christie.Specialty).toBe('Neurology');
    expect(christie.Email).toBe('clee@sunnybrook.example.ca');
    expect(christie['Location of medical degree']).toBe("Queen's University");
    expect(christie['Date of license']).toBe('2012-07-01');
  } finally {
    await cleanup();
  }
});

test('Mock 7b: Reset-to-page-1 without numeric page links restores via Next stepping without inflating page count', async () => {
  test.setTimeout(60000);
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { mockPage, panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-cpso?noNumeric=1&pages=3&loadDelayMs=500&pageDelayMs=300`
    );
    await expect(mockPage.locator('#physicianTable tbody tr')).toHaveCount(2, { timeout: 10000 });
    await panelPage.reload();
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found', {
      timeout: 10000,
    });

    await configureFastDelays(panelPage, 3);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 45000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('6');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows).toHaveLength(6);
    expect(csv.rows.map((r) => r.Name)).toEqual([
      'Dr. Clara Henderson',
      'Dr. Benjamin Patel',
      'Dr. Christie Lee',
      'Dr. David Okafor',
      'Dr. Evelyn Park',
      'Dr. Farid Haddad',
    ]);
  } finally {
    await cleanup();
  }
});

test('Mock 8: CPSBC-style Material Icons stripped + referer-gated detail page fallback to in-page click across pages', async () => {
  test.setTimeout(60000);
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    await fetch(`${baseUrl}/mock-cpsbc/reset`);
    const { panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/mock-cpsbc/search-result`
    );
    await expect(panelPage.getByTestId('detection-badge')).toContainText('2 doctors found');

    await configureFastDelays(panelPage, 5);
    await panelPage.getByTestId('start-btn').click();

    await expect(panelPage.getByTestId('job-phase')).toContainText('COMPLETED', { timeout: 30000 });
    await expect(panelPage.getByTestId('stat-extracted')).toHaveText('4');

    const csv = await exportAndReadCsv(panelPage);
    expect(csv.rows).toHaveLength(4);
    expect(csv.rows.map((r) => r.Name)).toEqual([
      'Brosseuk, Albert Alexander',
      'Bonakdar, Hamid Reza',
      'Boone, Robert Harvey',
      'Brown, Kathryn Mary',
    ]);
    for (const row of csv.rows) {
      expect(row.Name).not.toContain('arrow_forward');
    }

    const brosseuk = csv.rows.find((r) => r.Name === 'Brosseuk, Albert Alexander')!;
    expect(brosseuk.Sex).toBe('Male');
    expect(brosseuk.Specialty).toBe('Specialty practice - cardiology, internal medicine');
    expect(brosseuk.Location).toBe('Vancouver, BC');
    expect(brosseuk['Location of medical degree']).toBe('University of British Columbia');
    expect(brosseuk['Date of medical degree']).toBe('1968');
    expect(brosseuk['Phone number']).toBe('604-555-0101');
    expect(brosseuk['Unmapped Fields (JSON)']).toContain(
      'Royal College of Physicians and Surgeons of Canada'
    );

    const brown = csv.rows.find((r) => r.Name === 'Brown, Kathryn Mary')!;
    expect(brown['Location of medical degree']).toBe('University of Calgary');
    expect(brown['Date of medical degree']).toBe('2007');

    const statsRes = await fetch(`${baseUrl}/mock-cpsbc/stats`);
    const stats = (await statsRes.json()) as {
      rejectedNoReferer: number;
      acceptedWithReferer: number;
      page1Loads: number;
      page2Loads: number;
    };
    expect(stats.rejectedNoReferer).toBe(1);
    expect(stats.acceptedWithReferer).toBe(4);
    expect(stats.page1Loads).toBeLessThanOrEqual(3);
    expect(stats.page2Loads).toBeGreaterThanOrEqual(1);
  } finally {
    await cleanup();
  }
});

test('Start button disables rainbow hover and click feedback when no valid list is detected', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(
      context,
      extensionId,
      `${baseUrl}/not-a-directory`
    );
    await expect(panelPage.getByTestId('detection-badge')).toContainText(
      'No doctors detected on page'
    );

    const startBtn = panelPage.getByTestId('start-btn');
    await expect(startBtn).toBeDisabled();

    const ring = panelPage.locator('.rainbow-border-ring');
    await expect(ring).toHaveAttribute('data-disabled', 'true');
    await expect(panelPage.locator('.rainbow-spinner')).toHaveCount(0);

    await startBtn.hover({ force: true });
    await expect(ring).toHaveAttribute('data-hovered', 'false');
    const beforeOpacity = await ring.evaluate((el) => getComputedStyle(el, '::before').opacity);
    expect(Number(beforeOpacity)).toBe(0);
    const cursor = await startBtn.evaluate((el) => getComputedStyle(el).cursor);
    expect(cursor).toBe('not-allowed');
  } finally {
    await cleanup();
  }
});

test('Bug report UI validates, attaches telemetry/errors, includes honeypot, and shows vague confirmation', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const mockUrl = `${baseUrl}/mock-table`;
    const { panelPage } = await openMockAndPanel(context, extensionId, mockUrl);
    await expect(panelPage.getByTestId('detection-badge')).toContainText('doctors found');

    // Trigger a synthetic console error inside the panel to verify recentErrors telemetry
    await panelPage.evaluate(() => {
      console.error('synthetic-panel-bug-error');
    });

    const captured: { payload: Record<string, unknown> | null } = { payload: null };
    await panelPage.route(BUG_REPORT_ENDPOINT, async (route) => {
      captured.payload = JSON.parse(route.request().postData() || '{}') as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        headers: {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
        },
        body: JSON.stringify({
          success: true,
          issueNumber: 42,
          issueUrl: 'https://github.com/andre-fong/doctor-bulk-enrichment/issues/42',
        }),
      });
    });

    await panelPage.getByTestId('report-bug-link').click();
    await expect(panelPage.getByTestId('bug-report-url')).toHaveValue(mockUrl);

    // Verify off-screen honeypot attributes and position
    const honeypot = panelPage.getByTestId('bug-report-honeypot');
    await expect(honeypot).toHaveAttribute('name', 'website');
    await expect(honeypot).toHaveAttribute('tabindex', '-1');
    await expect(honeypot).toHaveAttribute('aria-hidden', 'true');
    await expect(honeypot).toHaveAttribute('autocomplete', 'off');
    const honeypotLeft = await honeypot.evaluate((el) => el.getBoundingClientRect().left);
    expect(honeypotLeft).toBeLessThanOrEqual(-9000);

    // Verify recent errors disclosure contains our synthetic error
    const errorsDetails = panelPage.getByTestId('bug-report-errors-details');
    await expect(errorsDetails).toContainText('recent extension error');
    await errorsDetails.locator('summary').click();
    await expect(panelPage.getByTestId('bug-report-errors-preview')).toContainText(
      'synthetic-panel-bug-error'
    );

    // Client-side validation rejects too-short description without sending network request
    await panelPage.getByTestId('bug-report-description').fill('too short');
    await panelPage.getByTestId('bug-report-submit-btn').click();
    await expect(panelPage.getByTestId('bug-report-description-error')).toContainText(
      'at least 10 characters'
    );
    expect(captured.payload).toBeNull();

    // Valid submit sends expected payload and renders vague confirmation + GitHub link
    const descriptionText = 'Next page pagination button fails on directory search results.';
    await panelPage.getByTestId('bug-report-description').fill(descriptionText);
    await panelPage.getByTestId('bug-report-submit-btn').click();

    const successEl = panelPage.getByTestId('bug-report-success');
    await expect(successEl).toContainText('Thanks for the report');
    await expect(successEl).not.toContainText('42');

    const issueLink = panelPage.getByTestId('bug-report-issue-link');
    await expect(issueLink).toHaveAttribute(
      'href',
      'https://github.com/andre-fong/doctor-bulk-enrichment/issues/42'
    );

    expect(captured.payload).not.toBeNull();
    expect(captured.payload).toMatchObject({
      url: mockUrl,
      description: descriptionText,
      extensionVersion: '1.0.0',
      website: '',
    });
    expect(typeof captured.payload?.userAgent).toBe('string');
    expect((captured.payload?.userAgent as string).length).toBeGreaterThan(0);
    expect(
      (captured.payload?.recentErrors as string[]).some((e) =>
        e.includes('synthetic-panel-bug-error')
      )
    ).toBe(true);

    await panelPage.getByTestId('bug-report-done-btn').click();
    await expect(panelPage.getByTestId('start-btn')).toBeVisible();
  } finally {
    await cleanup();
  }
});

test('Bug report UI surfaces 429 rate-limit message while preserving user input', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-table`);
    await panelPage.route(BUG_REPORT_ENDPOINT, async (route) => {
      await route.fulfill({
        status: 429,
        headers: {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
          'retry-after': '900',
        },
        body: JSON.stringify({
          error: 'Too many bug reports submitted. Please try again later.',
        }),
      });
    });

    await panelPage.getByTestId('report-bug-link').click();
    const typed = 'Extractor stops mid-way on page 3 when detail opens in a new tab.';
    await panelPage.getByTestId('bug-report-description').fill(typed);
    await panelPage.getByTestId('bug-report-submit-btn').click();

    await expect(panelPage.getByTestId('bug-report-error')).toHaveText(
      'Too many bug reports submitted. Please try again later.'
    );
    await expect(panelPage.getByTestId('bug-report-description')).toHaveValue(typed);
  } finally {
    await cleanup();
  }
});

test('Bug report preserves unsaved Settings edits and does not leak background tab URLs', async () => {
  const { context, extensionId, cleanup } = await launchWithExtension();
  try {
    // Part 1: Unsaved Settings state preserved when opening and closing bug report
    const { panelPage } = await openMockAndPanel(context, extensionId, `${baseUrl}/mock-table`);
    await panelPage.getByTestId('open-settings-btn').click();
    await panelPage.getByTestId('min-delay-input').fill('1234');
    await panelPage.getByTestId('report-bug-link').click();
    await expect(panelPage.getByTestId('bug-report-submit-btn')).toBeVisible();
    await panelPage.getByTestId('bug-report-back-btn').click();
    await expect(panelPage.getByTestId('min-delay-input')).toHaveValue('1234');

    // Part 2: No background-tab URL leak when active tab is chrome-extension://
    const standalonePanel = await context.newPage();
    await standalonePanel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await standalonePanel.bringToFront();
    await standalonePanel.getByTestId('report-bug-link').click();
    await expect(standalonePanel.getByTestId('bug-report-url')).toHaveValue('');
  } finally {
    await cleanup();
  }
});
