import { execSync } from 'node:child_process';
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

/**
 * Version de l'application (EVO-125), au format de nos versions : date de construction (AAAA.MM.JJ, heure de Paris) et
 * commit court, « 2026.12.22-3a1227e ». Commit de la CI (GITHUB_SHA, posée par GitHub Actions à chaque étape), sinon celui
 * du dépôt (git), sinon « dev ». VITE_APP_VERSION, si elle est fournie, l'emporte telle quelle.
 */
function buildVersion(): string {
  if (process.env.VITE_APP_VERSION) return process.env.VITE_APP_VERSION;
  let commit = (process.env.GITHUB_SHA ?? '').slice(0, 7);
  if (!commit) {
    try {
      commit = execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      commit = '';
    }
  }
  if (!/^[0-9a-f]{7}$/.test(commit)) return 'dev';
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date()).replace(/-/g, '.');
  return `${day}-${commit}`;
}

export default defineConfig(({ command, mode }) => {
  const privateEnv = loadEnv(mode, envDir, 'LINGUACAP_');
  const apiProxy = privateEnv.LINGUACAP_API_PROXY;
  const hosted = mode === 'integration';
  // Développement et tests : « dev » (aucune annonce de mise à jour entre deux commits) ; build : date et commit.
  const version = command === 'build' ? buildVersion() : process.env.VITE_APP_VERSION ?? 'dev';
  const versionFile = JSON.stringify({ version });
  return {
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [
      react(),
      {
        // Version publiée (EVO-125) : relue par l'application restée ouverte pour proposer la mise à jour.
        name: 'linguacap-version',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'version.json', source: versionFile });
        },
        configureServer(server) {
          server.middlewares.use('/version.json', (_request, response) => {
            response.setHeader('content-type', 'application/json');
            response.setHeader('cache-control', 'no-store');
            response.end(versionFile);
          });
        },
      },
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
