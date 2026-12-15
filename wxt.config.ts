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

    const baseManifest: Record<string, unknown> = {
      name: 'Medical Directory Extractor',
      version: '1.0.0',
      description:
        'Generalized cross-browser medical directory extraction extension (Proposal 1A) for Chrome and Firefox.',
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
          id: 'medical-directory-extractor@proposal1a.local',
          strict_min_version: '121.0',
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
