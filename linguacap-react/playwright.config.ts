import { defineConfig, devices } from '@playwright/test';

// Ports réglables (LINGUACAP_DEMO_PORT, LINGUACAP_MOCK_PORT) : plusieurs copies du dépôt peuvent passer leurs tests en même
// temps. Les tests lisent l'adresse du simulateur dans LINGUACAP_MOCK_URL (fixée ici, transmise aux processus de test).
const demoPort = Number(process.env.LINGUACAP_DEMO_PORT ?? 5183);
const mockPort = Number(process.env.LINGUACAP_MOCK_PORT ?? 5191);
const baseURL = `http://127.0.0.1:${demoPort}`;
process.env.LINGUACAP_DEMO_URL = baseURL;
process.env.LINGUACAP_MOCK_URL = `http://127.0.0.1:${mockPort}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: '50%',
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
  },
  webServer: [{
    command: `npm run dev -- --port ${demoPort} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    env: { VITE_LINGUACAP_MODE: 'demo' },
  }, {
    command: `npm run dev:mock -- --port ${mockPort} --strictPort`,
    url: `http://127.0.0.1:${mockPort}`,
    reuseExistingServer: false,
  }],
});
