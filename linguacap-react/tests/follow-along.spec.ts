import { expect as baseExpect, test, type Page } from '@playwright/test';

// Écoute suivie sur le simulateur : la leçon « Aussprache » (alphabet puis cinq listes de mots) a des sons synthétiques
// dont chaque unité est une rafale sonore. Le navigateur décode le son, aligne les unités, allume celle qui est jouée
// et la rejoue au clic ; « À vous » fait prononcer chaque lettre (reconnaissance vocale simulée) et « J'ai terminé la
// leçon » attend la fin de l'entraînement, sauf choix explicite de continuer sans micro.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const A1 = 'b1000000-0000-4000-8000-0000000000a1';
const lesson = (activityId: string, reset = true) => `/espace/bibliotheque/${A1}/${activityId}?as=eleve-autonome${reset ? '&reset=1' : ''}`;

/**
 * Reconnaissance vocale simulée : renvoie le texte de la cible affichée (`echo`), un mot hors sujet (`wrong`) ou rien
 * (`silent`), selon `window.__speech`.
 */
async function fakeSpeech(page: Page) {
  await page.addInitScript(() => {
    type Handler = ((event: unknown) => void) | null;
    class FakeRecognition {
      lang = 'de-DE'; interimResults = false; maxAlternatives = 1; continuous = false;
      onresult: Handler = null; onerror: Handler = null; onend: (() => void) | null = null;
      private timer = 0;
      start() {
        const scope = window as unknown as { __speech?: string; __heard?: string[] };
        this.timer = window.setTimeout(() => {
          const target = document.querySelector('.fl-target b, .fl-target > span')?.textContent?.trim() ?? '';
          const mode = scope.__speech ?? 'echo';
          (scope.__heard ??= []).push(target);
          if (mode !== 'silent') {
            const alternative = { transcript: mode === 'wrong' ? 'Hallo' : target, confidence: 0.9 };
            const result = Object.assign([alternative], { isFinal: true });
            this.onresult?.({ resultIndex: 0, results: [result] });
          }
          window.setTimeout(() => this.onend?.(), 20);
        }, 150);
      }
      stop() { window.clearTimeout(this.timer); window.setTimeout(() => this.onend?.(), 10); }
      abort() { window.clearTimeout(this.timer); window.setTimeout(() => this.onend?.(), 10); }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition });
  });
}

const alphabetCard = (page: Page) => page.locator('.fl-card.is-letters');

test('alphabet : chaque lettre s’allume pendant la lecture et se réécoute au clic', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto(lesson('a1-hallo-aussprache'));
  const card = alphabetCard(page);
  await expect(card).toHaveClass(/is-ready/);
  const letters = card.locator('.fl-letter');
  await expect(letters).toHaveCount(26);
  await expect(card.getByText('Chaque lettre s’allume quand elle est prononcée.', { exact: false })).toBeVisible();

  // Clic sur C : la lettre s'allume, le passage est joué puis le lecteur s'arrête de lui-même.
  const c = card.getByRole('button', { name: 'Réécouter la lettre C' });
  await c.click();
  await expect(c).toHaveAttribute('aria-current', 'true');
  const audio = card.locator('audio');
  await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
  const stopped = await audio.evaluate((element: HTMLAudioElement) => element.currentTime);
  expect(stopped).toBeGreaterThan(0.5);
  await expect(c).toHaveAttribute('aria-current', 'true');

  // Lecture complète : la surbrillance avance de lettre en lettre.
  await card.getByRole('button', { name: /^Écouter/ }).click();
  await expect(card.getByRole('button', { name: 'Réécouter la lettre E' })).toHaveAttribute('aria-current', 'true');
  await expect(card.getByRole('button', { name: 'Réécouter la lettre H' })).toHaveAttribute('aria-current', 'true');
  await card.getByRole('button', { name: 'Mettre en pause' }).click();

  // Les listes de mots suivent ligne par ligne, repliables nulle part : le texte est visible dans la leçon.
  const words = page.locator('.fl-card.is-lines').first();
  await expect(words).toHaveClass(/is-ready/);
  const line = words.getByRole('button', { name: /^Réécouter : / }).nth(1);
  await line.click();
  await expect(line).toHaveAttribute('aria-current', 'true');
});

test('À vous : l’élève prononce les lettres, la fin de la leçon attend l’entraînement', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto(lesson('a1-hallo-aussprache'));
  const card = alphabetCard(page);
  await expect(card).toHaveClass(/is-ready/);
  const finish = page.getByRole('button', { name: 'J’ai terminé la leçon' });
  await expect(finish).toBeDisabled();
  // Alphabet (26 lettres) et cinq listes de quatre mots : 46 éléments à prononcer.
  await expect(page.getByText('Prononcez chaque lettre et répétez chaque élément après le modèle (« À vous ») pour terminer la leçon : encore 46.')).toBeVisible();

  const practice = card.getByRole('region', { name: 'À vous : prononcez chaque lettre' });
  await practice.getByRole('button', { name: 'Commencer' }).click();
  // A, B, C prononcées : chaque lettre réussie est cochée et le compteur avance.
  await expect(practice.locator('.fl-practice-count')).toHaveText('3/26', { timeout: 20_000 });
  await page.evaluate(() => { (window as unknown as { __speech: string }).__speech = 'wrong'; });
  await expect(practice.getByText('Pas tout à fait. Réécoutez le modèle et réessayez.')).toBeVisible({ timeout: 20_000 });
  await expect(practice.getByText('Hallo')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Réécouter la lettre A, bien prononcée' })).toBeVisible();

  // Deux échecs : l'élève peut passer la lettre, notée « à revoir ».
  await practice.getByRole('button', { name: 'Réessayer' }).click();
  await practice.getByRole('button', { name: 'Passer, à revoir' }).click();
  await expect(card.getByRole('button', { name: /Réécouter la lettre [D-Z], à revoir/ })).toHaveCount(1);
  await practice.getByRole('button', { name: 'Pause' }).click();

  // L'avancement est gardé : au retour, l'entraînement reprend où il en était.
  await page.goto(lesson('a1-hallo-aussprache', false));
  await expect(alphabetCard(page)).toHaveClass(/is-ready/);
  await expect(alphabetCard(page).locator('.fl-practice-count')).toHaveText('4/26');
  await expect(alphabetCard(page).getByRole('button', { name: 'Reprendre' })).toBeVisible();

  // Sans micro : l'élève peut terminer la leçon sans s'entraîner, par un choix explicite.
  await page.getByRole('button', { name: 'Je ne peux pas utiliser de micro : terminer sans m’entraîner' }).click();
  await expect(page.getByRole('button', { name: 'J’ai terminé la leçon' })).toBeEnabled();
});

test('dialogue : la réplique jouée s’allume dans sa bulle et se réécoute', async ({ page }) => {
  await page.goto(lesson('a1-hallo-dialog'));
  const card = page.locator('.fl-card.is-lines');
  await expect(card).toHaveClass(/is-ready/);
  const bubbles = card.locator('.fl-bubble');
  await expect(bubbles.first()).toBeVisible();
  expect(await bubbles.count()).toBeGreaterThan(3);
  const second = bubbles.nth(1);
  await second.click();
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(second).toHaveClass(/is-active/);
  await expect.poll(() => card.locator('audio').evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
});
