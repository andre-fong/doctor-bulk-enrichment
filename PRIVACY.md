# Privacy Policy — Medical Directory Extractor

**Effective Date:** December 15, 2026

Medical Directory Extractor is designed to process directory pages locally on your device. This policy explains what data the extension handles, when anything leaves your device, and how to contact us.

---

## 1. Local-Only Extraction & Storage

- All extracted directory records are stored locally in your browser's **IndexedDB** (`med_directory_extractor_db`, stores: `records`, `skipped`).
- Extension settings, active job progress, and custom Site Profiles are stored locally in extension storage (`storage.local`), and the optional debug-mode toggle (`mde_debug_mode`) is stored locally in `localStorage`.
- Recent extension error logs (up to 10 entries) are held transiently in `storage.session` (cleared when the browser closes) and are never sent anywhere unless you submit a bug report.
- **Extracted records never leave your device** unless you explicitly click **Export CSV** to save a file to your computer.

---

## 2. Voluntary Bug Reports

The extension never transmits data in the background. Data leaves your device **only** when you open **Report a bug** and click **Submit Report**. Each submitted report includes:

- **Page URL** (pre-filled from the active tab when `http://` or `https://`; editable before sending—a valid `http://` or `https://` URL is required to submit, though you may trim query parameters or path segments)
- **Description / Steps to Reproduce** that you enter
- **Extension Version** and **Browser User Agent**
- **Recent Errors** (up to 10 recent runtime/console or extraction failure messages, previewable in the form before sending; extraction failure logs omit doctor text snippets and profile URLs)

### How Bug Reports Are Processed
- Reports are sent over HTTPS to our serverless endpoint on Vercel (`doctor-bulk-enrichment-three.vercel.app`) and converted into a GitHub issue in `andre-fong/doctor-bulk-enrichment` (which is publicly visible if the repository is public). Please avoid including sensitive or personal information in bug descriptions or URLs.
- To prevent spam and abuse, the Vercel endpoint checks your client IP address in memory for up to **15 minutes** (allowing at most 5 reports per 15-minute window). IP addresses are **not** persisted to any database or forwarded to GitHub.

### Firefox Data Collection Consent
- On Firefox (140+), the extension declares `"required": ["none"]` for baseline operation and requests optional consent for `technicalAndInteraction` and `browsingActivity` only when you click **Submit Report**.
- You can review or revoke this consent at any time in Firefox under `about:addons` → **Medical Directory Extractor** → **Permissions and data**.

---

## 3. No Tracking, Ads, or Remote Code

- **No analytics or advertising:** The extension contains no tracking pixels, telemetry SDKs, or ad networks.
- **No sale or third-party sharing:** We do not sell, rent, or transfer user data to third parties, except transmitting a bug report through Vercel and GitHub strictly at your request.
- **No remote scripts or fonts:** All application code, styles, and fonts are bundled directly inside the extension package.

---

## 4. User Responsibility

You are responsible for ensuring that your use of the extension complies with the terms of service, robots/access rules, and applicable privacy or data-protection laws of the websites you visit.

---

## 5. Contact & Data Removal Requests

If you have privacy questions or would like a submitted bug report issue edited or removed, please open an issue at:

https://github.com/andre-fong/doctor-bulk-enrichment/issues
