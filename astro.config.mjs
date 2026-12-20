// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { site, modules } from './site.config.ts';
import { definitions } from './src/modules/index.ts';
import { readdirSync, readFileSync, existsSync } from 'node:fs';

// The guides index is noindex until at least one guide is published (draft: false), so keep it out of the sitemap until then.
const guidesDir = new URL('./content/guides/', import.meta.url);
const publishedGuides = existsSync(guidesDir) ? readdirSync(guidesDir).filter((f) => f.endsWith('.md') && !/^draft:\s*true\s*$/m.test(readFileSync(new URL(f, guidesDir), 'utf8'))).length : 0;

/** Injects routes only for enabled modules: disabled ones ship nothing. */
/** @returns {import('astro').AstroIntegration} */
function upstreamModules() {
  return {
    name: 'upstream-modules',
    hooks: {
      'astro:config:setup': ({ injectRoute, logger }) => {
        for (const m of modules) {
          const def = definitions[m.id];
          if (!m.enabled || !def) continue;
          for (const r of def.routes) injectRoute({ pattern: r.pattern, entrypoint: `./src/modules/${m.id}/${r.entrypoint}` });
        }
        logger.info(`modules on: ${modules.filter((m) => m.enabled).map((m) => m.id).join(', ')}`);
      },
    },
  };
}

export default defineConfig({
  site: site.url,
  output: 'static',
  trailingSlash: 'ignore',
  integrations: [
    upstreamModules(),
    react(),
    sitemap({ filter: (page) => !/\/(styleguide|status|saved|signin|account|account\/unsubscribe|jobs\/view)\/?$/.test(page) && (publishedGuides > 0 || !/\/guides\/?$/.test(page)) }), // keep noindex pages out: listing them is a Search Console error
  ],
  vite: { plugins: [tailwindcss()] },
});
