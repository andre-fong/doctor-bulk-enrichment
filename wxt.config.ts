import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  zip: {
    exclude: ['api', 'api/**', 'vercel.json', 'public', 'public/**'],
    excludeSources: ['api', 'api/**', 'vercel.json', 'public', 'public/**'],
  },
  manifest: ({ browser }) => {
    const isFirefox = browser === 'firefox';

    // `version` is intentionally omitted: WXT reads it from package.json, so bump it there only.
    const baseManifest: Record<string, unknown> = {
      name: 'Medical Directory Extractor',
      description:
        'Export doctor listings from medical directory search results to CSV, with multi-page support and multilingual field mapping.',
      permissions: isFirefox
        ? ['storage', 'tabs', 'alarms', 'unlimitedStorage']
        : ['storage', 'tabs', 'alarms', 'unlimitedStorage', 'sidePanel'],
      host_permissions: ['<all_urls>'],
      action: {
        default_title: 'Medical Directory Extractor',
      },
      icons: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },
    };

    if (isFirefox) {
      baseManifest.browser_specific_settings = {
        gecko: {
          // Permanent once published on AMO. Do not change.
          id: 'medical-directory-extractor@andre-fong.github.io',
          // 140+ is required for Firefox's built-in data collection consent.
          strict_min_version: '140.0',
          // Nothing is transmitted by default. The optional in-extension bug report
          // sends the page URL (browsingActivity) plus version, user agent, and recent
          // error logs (technicalAndInteraction), and asks for consent before sending.
          data_collection_permissions: {
            required: ['none'],
            optional: ['technicalAndInteraction', 'browsingActivity'],
          },
        },
      };
      baseManifest.sidebar_action = {
        default_panel: 'sidepanel.html',
        default_title: 'Medical Directory Extractor',
        default_icon: {
          16: 'icon/16.png',
          32: 'icon/32.png',
        },
      };
    } else {
      baseManifest.side_panel = {
        default_path: 'sidepanel.html',
      };
    }

    return baseManifest;
  },
});
