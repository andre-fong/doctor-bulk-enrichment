# Medical Directory Extractor

A generalized, cross-browser (**Chrome & Firefox Manifest V3**) extension that runs on medical registry or hospital directory search results pages after the user manually runs a search, visits each profile to extract structured details across **12 target regions / 8 languages**, paginates up to a user-specified page limit, and exports an RFC 4180 UTF-8 (with BOM) `.csv` file.

**Privacy Policy:** See [PRIVACY.md](PRIVACY.md).

---

## Scope

- **Capabilities:** Search-result detection, detail-view navigation and extraction, multi-page pagination, multilingual field mapping, deduplication, and local `.csv` export.
- **Local Processing:** All directory extraction and CSV generation happen locally in your browser; no extracted records are transmitted off-device.
- **User Responsibility:** Manually navigate to the target directory, apply active-physician filters, run the search before clicking **Start**, and ensure your use complies with the target site's terms of service and applicable privacy laws.

---

## Key Capabilities

1. **Two-Tier Generalized Extraction Engine**
   - **Tier 1 (Heuristic Auto-Detector):** Automatically recognizes repeating result rows across HTML `<table>` (filtering out `<thead>` and inline footer pager rows), `<ul>`/`<ol>`, `<dl>`, repeating `<div>`/`<article>` card grids, ARIA semantic grids/lists, open Shadow DOM trees, and same-origin `<iframe>`s while ignoring headers, navbars, filter sidebars, and footers.
   - **Tier 2 (Point-and-Click Picker & Site Profiles):** Interactive visual picker to teach result items, clickable profile triggers, pagination buttons, and optional detail-page root/per-field CSS overrides. Profiles persist by hostname + URL path pattern and support JSON import/export.
2. **Five Detail View Patterns + Multi-Tab Profiles**
   - Navigable `<a href>` links → single reusable background tab.
   - JS-spawned new tabs (`window.open` / `ng-click`) → automatic tab capture & cleanup.
   - In-page modals, drawers, and accordions → scoped extraction & clean close.
   - Same-tab SPA hash/history routes → spinner/DOM-settle waits + Back restoration.
   - Full-page form submissions / postbacks → durable `browser.storage.local` state machine surviving full reloads.
   - Scans hidden tab panels and safely clicks inner profile tabs matching multilingual education, qualification, registration, license, and contact keywords.
3. **Multilingual Field Mapping (12 Regions / 8 Languages)**
   - Extracts: `Name`, `Specialty`, `Sub-specialty`, `Location`, `DOB`, `Sex`, `Email`, `Phone number`, `Date of medical degree`, `Location of medical degree`, `Date of license` + toggleable metadata (`Profile URL`, `Source Page URL`, `Extracted At`, `Unmapped Fields (JSON)`).
   - Supports English, French, German, Italian, Danish, Norwegian, Swedish, and Finnish labels, separates icon-labeled phone vs. fax numbers (excluding fax from `Phone number`), and normalizes strictly unambiguous dates to ISO `YYYY-MM-DD` / `YYYY` while keeping ambiguous numeric dates verbatim.
4. **Resilience & Excel-Safe CSV Export**
   - IndexedDB record storage + `browser.storage.local` job state, randomized jitter throttling, and automatic pause/resume on CAPTCHA, HTTP 403/429, or login redirects.
   - RFC 4180 CSV with UTF-8 BOM (`\uFEFF`) so diacritics (`é, ü, ö, ä, ß, å, ø, æ`) open cleanly in Excel.

---

## Setup & Commands

```bash
npm install
npm run typecheck      # WXT prepare + TypeScript check
npm run test:unit      # Vitest unit tests (10 suites)
npm run build          # Production Chrome MV3 bundle -> .output/chrome-mv3
npm run build:firefox  # Production Firefox MV3 bundle -> .output/firefox-mv3
npm run zip            # Production Chrome MV3 zip -> .output/*.zip
npm run zip:firefox    # Production Firefox MV3 zip + sources zip -> .output/*.zip
npm run mock-server    # Standalone local mock directories at http://127.0.0.1:4173
npm run test:e2e       # Playwright Chrome MV3 E2E suite across all mock directories
```

---

## Loading Unpacked in Chrome & Firefox

### Google Chrome (MV3)
1. Build the Chrome bundle:
   ```bash
   npm run build
   ```
2. Open `chrome://extensions` and enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select:
   ```text
   .output/chrome-mv3
   ```
4. Navigate to a medical directory search results page, click the extension toolbar icon to open the **Side Panel**, verify detected items, configure `Max Pages` / delays, and click **Start Extraction**.

### Mozilla Firefox (MV3)
1. Build the Firefox MV3 bundle:
   ```bash
   npm run build:firefox
   ```
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on...** and select:
   ```text
   .output/firefox-mv3/manifest.json
   ```
4. Click the extension toolbar icon to open the native Firefox **Sidebar**.
   - *Note on Firefox MV3 permissions:* In temporary MV3 add-ons, Firefox may require granting site access on first run (`Extensions` icon → grant site permission, or click **Grant Site Access** in the sidebar banner if prompted).

---

## Using the Tier 2 Visual Picker & Site Profiles

1. Click **Select Doctor List** in the **1. Choose what to collect** section if auto-detection misses a custom layout.
2. Follow the floating on-page wizard:
   - Click the 1st and 2nd doctor items to generalize a CSS selector (all matching items highlight live).
   - Click the clickable name/profile trigger inside an item (or choose **Auto-detect inside item**).
   - Click the **Next** pagination button (or **Skip** for single-page results).
   - Pick the detail opening mode and click **Save Profile**.
3. On any profile detail page, click **Select Profile Fields** to override the detail container or individual target fields.
4. Manage, edit, import, or export profiles as JSON under **Settings → Site Profiles**.

---

## Bug Report Endpoint (Vercel)

In-extension bug reports are submitted to [api/report-bug.js](api/report-bug.js), which creates a labeled (`bug-report`) GitHub issue. The repository root deploys directly to Vercel using [vercel.json](vercel.json) (without running extension builds), and `api/` and `vercel.json` are excluded from all extension builds and zips via [wxt.config.ts](wxt.config.ts).

Configure these environment variables in your Vercel project settings:

- `GITHUB_TOKEN` (required) — GitHub personal access token with `Issues: Read and write` permission on the target repository (a fine-grained PAT is recommended).
- `GITHUB_REPO` (optional) — Target repository in `owner/repo` format (defaults to `andre-fong/doctor-bulk-enrichment`).
- `ALLOWED_ORIGINS` (optional) — Comma-separated list of allowed CORS origins (defaults to `chrome-extension://*` and `moz-extension://*`).

After deploying to Vercel, update `BUG_REPORT_ENDPOINT` in [src/lib/config/bug-report.ts](src/lib/config/bug-report.ts) and rebuild the extension (`npm run build` / `npm run build:firefox`).

---

## Building from Source (Store Reviewers)

For Mozilla Add-ons (AMO) source review and reproducible builds:

- **Environment:** Node.js `22.20.0` (LTS) and `npm`
- **Install & Build (Firefox MV3):**
  ```bash
  npm ci
  npm run zip:firefox
  ```
- **Outputs:**
  - Unpacked Firefox MV3 extension: `.output/firefox-mv3/`
  - Packaged Firefox MV3 zip: `.output/medical-directory-extractor-<version>-firefox.zip`
  - Packaged Chrome MV3 zip (via `npm run zip`): `.output/medical-directory-extractor-<version>-chrome.zip`
- **Excluded Server Files:** `api/` and `vercel.json` belong solely to the standalone Vercel bug-report endpoint and are excluded from extension builds and zip archives in [wxt.config.ts](wxt.config.ts).
