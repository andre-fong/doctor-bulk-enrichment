export function renderHtmlShell(title: string, body: string, headExtra = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; color: #0f172a; background: #f8fafc; }
    header, footer { padding: 10px 14px; background: #e2e8f0; border-radius: 6px; margin-bottom: 16px; }
    footer { margin-top: 24px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; background: #fff; }
    th, td { padding: 10px 12px; border: 1px solid #cbd5e1; text-align: left; }
    th { background: #f1f5f9; }
    .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
    .doc-card { background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55); display: flex; align-items: center; justify-content: center; }
    .modal { background: #fff; border-radius: 10px; padding: 20px; width: 460px; max-width: 90vw; box-shadow: 0 20px 40px rgba(0,0,0,0.25); }
    .loading.active { padding: 16px; background: #fef3c7; border: 1px solid #f59e0b; border-radius: 6px; margin: 12px 0; }
    .pager { margin-top: 16px; display: flex; gap: 10px; align-items: center; }
    .tab-bar { display: flex; gap: 8px; margin: 12px 0; }
    .tab-btn { padding: 6px 12px; border: 1px solid #94a3b8; border-radius: 6px; background: #fff; cursor: pointer; }
    .tab-btn.active { background: #0d9488; color: #fff; border-color: #0d9488; }
    .row { display: flex; gap: 12px; padding: 6px 0; border-bottom: 1px solid #e2e8f0; }
    .col-label { width: 180px; font-weight: 600; }
  </style>
  ${headExtra}
</head>
<body>
  <header>
    <nav><a href="/">Home</a> | <a href="/mock-table">Table</a> | <a href="/mock-modal">Modal</a> | <a href="/mock-spa">SPA</a> | <a href="/mock-multilingual">Multilingual</a> | <a href="/mock-postback">Postback</a> | <a href="/mock-ambiguous">Ambiguous</a></nav>
  </header>
  ${body}
  <footer>Mock Medical Directory Harness — For Proposal 1A Verification Only</footer>
</body>
</html>`;
}
