import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { hostedPublicFiles } from './hosted-public';
import { prerenderPublicPages } from './prerender';

const envDir = fileURLToPath(new URL('..', import.meta.url));
// Comme le Worker (workers/web-proxy) : seuls le lecteur YouTube sans cookie du Ciné-club et la vérification anti-robot
// Turnstile de l'inscription peuvent être intégrés dans un cadre.
// Sans frame-ancestors en développement, pour garder les aperçus des outils.
const developmentHeaders = {
  'content-security-policy': "frame-src https://www.youtube-nocookie.com https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'",
};

export default defineConfig(({ mode }) => {
  const privateEnv = loadEnv(mode, envDir, 'LINGUACAP_');
  const apiProxy = privateEnv.LINGUACAP_API_PROXY;
  const hosted = mode === 'integration';
  return {
    plugins: [
      react(),
      {
        name: 'linguacap-brand-assets',
        apply: 'build',
        generateBundle() {
          if (!hosted) return;
          for (const fileName of hostedPublicFiles()) {
            this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(`./public/${fileName}`, import.meta.url)) });
          }
        },
      },
      {
        // Hors connexion (EVO-067) : liste des fichiers du build, que le service worker garde tous une fois l'espace ouvert.
        name: 'linguacap-asset-list',
        apply: 'build',
        generateBundle(_options, bundle) {
          const files = Object.keys(bundle).filter((name) => name.startsWith('assets/') && /\.(js|css|woff2)$/.test(name)).sort();
          this.emitFile({ type: 'asset', fileName: 'asset-list.json', source: JSON.stringify(files.map((name) => `/${name}`)) });
        },
      },
      // Référencement (EVO-107) : pages publiques prérendues, coquille de l'application non indexée, plan du site.
      prerenderPublicPages(),
    ],
    envDir,
    build: { copyPublicDir: !hosted },
    server: {
      host: '127.0.0.1',
      proxy: apiProxy ? { '/api': { target: apiProxy, changeOrigin: true } } : undefined,
      headers: developmentHeaders,
    },
    preview: { headers: developmentHeaders },
  };
});
