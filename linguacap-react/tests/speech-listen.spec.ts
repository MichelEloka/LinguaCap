import { expect as baseExpect, test, type Page } from '@playwright/test';

// Écoute au micro commune (speech/listen.ts) sur la répétition orale du simulateur : la reconnaissance simulée reproduit
// les défauts des vrais navigateurs (micro lent à s'ouvrir, « rien entendu », pause au milieu de la phrase, texte
// provisoire jamais rendu final sur Android) et une prononciation approchée ; l'élève réussit du premier coup.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const A1 = 'b1000000-0000-4000-8000-0000000000a1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/** Écoute simulée : `audioAt` (ouverture du micro), résultats successifs, `endAt` (fin d'elle-même, sinon à l'arrêt). */
interface Session {
  audioAt?: number;
  results?: { at: number; segments: { text: string; final: boolean }[] }[];
  endAt?: number;
}

/**
 * Reconnaissance vocale simulée : chaque démarrage joue la session suivante de `window.__sessions` (la dernière se
 * répète). Dans les textes, TARGET est la phrase de la carte touchée, HEAD et TAIL ses deux moitiés, APPROX une
 * prononciation approchée (minuscules, ß dit « s », hésitation, premier mot répété).
 */
async function fakeRecognition(page: Page, sessions: Session[]) {
  await page.addInitScript((script: Session[]) => {
    const scope = window as unknown as { __sessions: Session[]; __starts: number; __settings: unknown[] };
    scope.__sessions = script;
    scope.__starts = 0;
    scope.__settings = [];
    let target = '';
    document.addEventListener('click', (event) => {
      const card = (event.target as Element | null)?.closest?.('.sx-speak');
      if (card) target = card.querySelector('.sx-speak-target')?.textContent?.trim() ?? '';
    }, true);
    const fill = (text: string) => {
      const words = target.replace(/[.,!?]/g, '').split(/\s+/).filter(Boolean);
      const half = Math.ceil(words.length / 2);
      const approx = `äh ${words[0]} ${words.join(' ')}`.toLowerCase().replace(/ß/g, 's');
      return text.replace('TARGET', target).replace('HEAD', words.slice(0, half).join(' ')).replace('TAIL', words.slice(half).join(' ')).replace('APPROX', approx);
    };
    type Handler = ((event?: unknown) => void) | null;
    class FakeRecognition {
      lang = ''; interimResults = false; maxAlternatives = 1; continuous = false;
      onresult: Handler = null; onerror: Handler = null; onend: Handler = null;
      onstart: Handler = null; onaudiostart: Handler = null; onspeechstart: Handler = null;
      private timers: number[] = [];
      private ended = false;
      start() {
        const session = scope.__sessions[Math.min(scope.__starts, scope.__sessions.length - 1)];
        scope.__starts += 1;
        scope.__settings.push({ continuous: this.continuous, maxAlternatives: this.maxAlternatives, lang: this.lang });
        const later = (at: number, action: () => void) => this.timers.push(window.setTimeout(action, at));
        later(session.audioAt ?? 50, () => { this.onstart?.(); this.onaudiostart?.(); });
        for (const step of session.results ?? []) {
          later(step.at, () => {
            this.onspeechstart?.();
            const results = step.segments.map((segment) => Object.assign([{ transcript: fill(segment.text), confidence: 0.9 }], { isFinal: segment.final }));
            this.onresult?.({ resultIndex: 0, results });
          });
        }
        if (session.endAt !== undefined) later(session.endAt, () => this.end());
      }
      private end() {
        if (this.ended) return;
        this.ended = true;
        this.timers.forEach((timer) => window.clearTimeout(timer));
        window.setTimeout(() => this.onend?.(), 10);
      }
      stop() { this.end(); }
      abort() { this.end(); }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition });
  }, sessions);
}

async function openSpeak(page: Page) {
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-nachsprechen?as=eleve-suivi&reset=1`);
  const card = page.locator('.study-question').first();
  await expect(card.getByRole('button', { name: 'Parler' })).toBeVisible();
  return card;
}

const starts = (page: Page) => page.evaluate(() => (window as unknown as { __starts: number }).__starts);

test('micro lent à s’ouvrir, rien entendu puis relance, prononciation approchée acceptée du premier coup', async ({ page }) => {
  await fakeRecognition(page, [
    // Première écoute : le micro met une seconde à s'ouvrir, l'élève n'a pas encore parlé, le navigateur abandonne.
    { audioAt: 1000, endAt: 1400 },
    { audioAt: 60, results: [{ at: 250, segments: [{ text: 'APPROX', final: true }] }], endAt: 400 },
  ]);
  const card = await openSpeak(page);
  await card.getByRole('button', { name: 'Parler' }).click();
  await expect(card.getByText('Ouverture du micro…')).toBeVisible();
  await expect(card.getByText('Attendez « Parlez ! » avant de dire la phrase.')).toBeVisible();
  await expect(card.getByText('Bien prononcé !')).toBeVisible();
  expect(await starts(page)).toBe(2);
  await expect(card.locator('.sx-speak-heard q')).toContainText('äh');
  const settings = await page.evaluate(() => (window as unknown as { __settings: { continuous: boolean; maxAlternatives: number; lang: string }[] }).__settings);
  expect(settings[0]).toEqual({ continuous: true, maxAlternatives: 5, lang: 'de-DE' });
});

test('pause au milieu de la phrase : l’écoute continue attend la fin, puis s’arrête seule au silence', async ({ page }) => {
  await fakeRecognition(page, [
    { results: [
      { at: 200, segments: [{ text: 'HEAD', final: false }] },
      { at: 500, segments: [{ text: 'HEAD', final: true }] },
      // 1,1 s de pause, plus courte que le silence de fin (1,3 s) : la suite est entendue.
      { at: 1600, segments: [{ text: 'HEAD', final: true }, { text: 'TAIL', final: true }] },
    ] },
  ]);
  const card = await openSpeak(page);
  const target = (await card.locator('.sx-speak-target').textContent())?.trim() ?? '';
  await card.getByRole('button', { name: 'Parler' }).click();
  await expect(card.getByText('Je vous écoute…')).toBeVisible();
  await expect(card.getByText('Bien prononcé !')).toBeVisible();
  expect(await starts(page)).toBe(1);
  const lastWord = target.replace(/[.,!?]/g, '').split(/\s+/).pop() ?? '';
  await expect(card.locator('.sx-speak-heard q')).toContainText(lastWord);
});

test('rien entendu jusqu’au bout : message clair, sans envoi', async ({ page }) => {
  await fakeRecognition(page, [{ audioAt: 50, endAt: 600 }]);
  const card = await openSpeak(page);
  await card.getByRole('button', { name: 'Parler' }).click();
  await expect(card.getByText(/Nous n’avons rien entendu\. Attendez « Parlez »/)).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText(/Pas encore/)).toHaveCount(0);
});

test.describe('Android', () => {
  test.use({ userAgent: ANDROID });

  test('texte provisoire jamais rendu final : il compte ; phrase coupée par une pause : l’écoute reprend', async ({ page }) => {
    await fakeRecognition(page, [
      // Android coupe l'écoute à la pause : la première moitié seulement, en texte provisoire.
      { results: [{ at: 200, segments: [{ text: 'HEAD', final: false }] }], endAt: 500 },
      // Relance : la fin de la phrase.
      { results: [{ at: 200, segments: [{ text: 'TAIL', final: false }] }], endAt: 450 },
    ]);
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    await expect(card.getByText('Bien prononcé !')).toBeVisible();
    expect(await starts(page)).toBe(2);
    const settings = await page.evaluate(() => (window as unknown as { __settings: { continuous: boolean }[] }).__settings);
    expect(settings.every((item) => item.continuous === false)).toBe(true);
  });
});
