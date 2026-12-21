import { expect as baseExpect, test, type Page } from '@playwright/test';
import { recognitionAcceptsTrack, VoiceMeter } from '../src/features/speech/capture';

// Capture du micro par l'application (speech/capture.ts) : sur ordinateur, elle ouvre le micro, amplifie la voix faible
// et donne ce son à la reconnaissance vocale, pour que l'élève soit entendu sans parler fort. Le micro est simulé (voix
// faible en salves) et la reconnaissance aussi : elle note si elle a reçu la piste de l'application.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const A1 = 'b1000000-0000-4000-8000-0000000000a1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const STORE = 'linguacap-speech-capture';

interface Session { audioAt?: number; results?: { at: number; segments: { text: string; final: boolean }[] }[]; endAt?: number }
interface Setup {
  /** Sessions jouées quand la reconnaissance reçoit la piste de l'application, et quand elle ouvre elle-même le micro. */
  withTrack: Session[];
  withoutTrack: Session[];
  /** Voix simulée : amplitude (0,01 : voix faible) et durée des salves. */
  amplitude?: number;
  voiceSeconds?: number;
  /** Marque du navigateur (`navigator.userAgentData`) : « Google Chrome » est vérifié, les autres sont surveillés. */
  brand?: string;
}
interface Probe { __mic: { calls: number; stopped: number; audio: unknown }; __starts: { track: string | null; continuous: boolean }[] }

/**
 * Micro simulé (`getUserMedia` rend une voix en salves de 300 ms toutes les 450 ms) et reconnaissance simulée : TARGET
 * est la phrase de la carte touchée, HEAD et TAIL ses deux moitiés.
 */
async function fakeDevice(page: Page, setup: Setup) {
  await page.addInitScript((script: Setup) => {
    const scope = window as unknown as Probe;
    scope.__mic = { calls: 0, stopped: 0, audio: null };
    scope.__starts = [];
    if (script.brand) {
      Object.defineProperty(Navigator.prototype, 'userAgentData', {
        configurable: true, get: () => ({ brands: [{ brand: script.brand, version: '158' }, { brand: 'Chromium', version: '158' }] }),
      });
    }
    navigator.mediaDevices.getUserMedia = async (constraints?: MediaStreamConstraints) => {
      scope.__mic.calls += 1;
      scope.__mic.audio = constraints?.audio ?? null;
      const context = new AudioContext();
      await context.resume();
      const oscillator = context.createOscillator();
      oscillator.type = 'sawtooth';
      oscillator.frequency.value = 180;
      const voice = context.createGain();
      voice.gain.value = 0;
      const from = context.currentTime + 0.25;
      for (let at = 0; at < (script.voiceSeconds ?? 6); at += 0.45) {
        voice.gain.setValueAtTime(script.amplitude ?? 0.01, from + at);
        voice.gain.setValueAtTime(0, from + at + 0.3);
      }
      const output = context.createMediaStreamDestination();
      oscillator.connect(voice);
      voice.connect(output);
      oscillator.start();
      const track = output.stream.getAudioTracks()[0];
      const stop = track.stop.bind(track);
      track.stop = () => { scope.__mic.stopped += 1; stop(); void context.close(); };
      return output.stream;
    };

    let target = '';
    document.addEventListener('click', (event) => {
      const card = (event.target as Element | null)?.closest?.('.sx-speak');
      if (card) target = card.querySelector('.sx-speak-target')?.textContent?.trim() ?? '';
    }, true);
    const fill = (text: string) => {
      const words = target.replace(/[.,!?]/g, '').split(/\s+/).filter(Boolean);
      const half = Math.ceil(words.length / 2);
      return text.replace('TARGET', target).replace('HEAD', words.slice(0, half).join(' ')).replace('TAIL', words.slice(half).join(' '));
    };
    type Handler = ((event?: unknown) => void) | null;
    const played = { withTrack: 0, withoutTrack: 0 };
    class FakeRecognition {
      lang = ''; interimResults = false; maxAlternatives = 1; continuous = false;
      onresult: Handler = null; onerror: Handler = null; onend: Handler = null;
      onstart: Handler = null; onaudiostart: Handler = null; onspeechstart: Handler = null;
      private timers: number[] = [];
      private ended = false;
      start(track?: MediaStreamTrack) {
        const kind = track ? 'withTrack' : 'withoutTrack';
        const list = script[kind];
        const session = list[Math.min(played[kind], list.length - 1)];
        played[kind] += 1;
        scope.__starts.push({ track: track ? `${track.kind}:${track.readyState}` : null, continuous: this.continuous });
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
  }, setup);
}

async function openSpeak(page: Page) {
  await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-nachsprechen?as=eleve-suivi&reset=1`);
  const card = page.locator('.study-question').first();
  await expect(card.getByRole('button', { name: 'Parler' })).toBeVisible();
  return card;
}

const probe = (page: Page) => page.evaluate(() => {
  const scope = window as unknown as Probe;
  return { mic: scope.__mic, starts: scope.__starts };
});
const ring = (page: Page) => page.locator('.study-question').first().locator('.sx-mic-wave')
  .evaluate((node) => Number((node as HTMLElement).style.getPropertyValue('--mic-level') || 0));
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORE);
const heardWhole: Session[] = [{ results: [{ at: 2200, segments: [{ text: 'TARGET', final: true }] }] }];
const deaf: Session[] = [{ audioAt: 50 }];

test.describe('ordinateur', () => {
  test.use({ userAgent: DESKTOP });

  test('voix faible : l’application ouvre le micro, l’amplifie et donne sa piste à la reconnaissance', async ({ page }) => {
    await fakeDevice(page, { withTrack: heardWhole, withoutTrack: deaf, brand: 'Google Chrome' });
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    // La voix captée s'affiche avant que la reconnaissance ait rendu un mot ; l'anneau du micro suit son niveau, amplifié.
    await expect(card.getByText('Je vous écoute…')).toBeVisible();
    await expect(card.locator('.sx-speak-heard')).toHaveCount(0);
    await expect.poll(() => ring(page)).toBeGreaterThanOrEqual(0.4);
    await expect(card.getByText('Bien prononcé !')).toBeVisible();
    const { mic, starts } = await probe(page);
    expect(mic.calls).toBe(1);
    expect(mic.audio).toMatchObject({ autoGainControl: true, noiseSuppression: true, echoCancellation: true });
    expect(starts).toEqual([{ track: 'audio:live', continuous: true }]);
    // Le micro est libéré à la fin de l'écoute, l'anneau retombe.
    expect(mic.stopped).toBe(1);
    expect(await ring(page)).toBe(0);
  });

  test('élève qui parle encore : ni le silence de la reconnaissance ni la durée maximale ne le coupent', async ({ page }) => {
    await fakeDevice(page, {
      // La reconnaissance rend la première moitié, puis plus rien pendant trois secondes alors que l'élève parle.
      withTrack: [{ results: [
        { at: 400, segments: [{ text: 'HEAD', final: true }] },
        { at: 3400, segments: [{ text: 'HEAD', final: true }, { text: 'TAIL', final: true }] },
      ] }],
      withoutTrack: deaf, brand: 'Google Chrome',
    });
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    await expect(card.getByText('Bien prononcé !')).toBeVisible();
    expect((await probe(page)).starts).toHaveLength(1);
  });

  test('navigateur dérivé où la piste ne rend aucun texte : la même écoute reprend par son micro, la piste est écartée', async ({ page }) => {
    await fakeDevice(page, {
      withTrack: deaf,
      withoutTrack: [{ results: [{ at: 300, segments: [{ text: 'TARGET', final: true }] }] }],
      brand: 'Microsoft Edge', voiceSeconds: 8,
    });
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    await expect(card.getByText('Bien prononcé !')).toBeVisible({ timeout: 20_000 });
    const first = await probe(page);
    expect(first.starts.map((start) => start.track)).toEqual(['audio:live', null]);
    expect(first.mic.stopped).toBe(1);
    expect(await stored(page)).toBe('off:158');
    // Essais suivants : le micro du navigateur directement, sans ouvrir celui de l'application.
    const second = page.locator('.study-question').nth(1);
    await second.getByRole('button', { name: 'Parler' }).click();
    await expect(second.getByText('Bien prononcé !')).toBeVisible();
    const after = await probe(page);
    expect(after.mic.calls).toBe(1);
    expect(after.starts.map((start) => start.track)).toEqual(['audio:live', null, null]);
  });

  test('bruit de fond sans parole : « entendu mais pas compris », et la piste n’est pas écartée', async ({ page }) => {
    await fakeDevice(page, { withTrack: deaf, withoutTrack: deaf, brand: 'Microsoft Edge', voiceSeconds: 4 });
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    await expect(card.getByText(/Nous vous avons entendu, mais sans reconnaître les mots/)).toBeVisible({ timeout: 40_000 });
    await expect(card.getByText(/Pas encore/)).toHaveCount(0);
    expect(await stored(page)).toBeNull();
    expect((await probe(page)).starts.map((start) => start.track)).toEqual(['audio:live', null]);
  });

  test('la piste a rendu un texte : elle est confirmée pour cette version du navigateur', async ({ page }) => {
    await fakeDevice(page, { withTrack: [{ results: [{ at: 500, segments: [{ text: 'TARGET', final: true }] }] }], withoutTrack: deaf, brand: 'Microsoft Edge' });
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    await expect(card.getByText('Bien prononcé !')).toBeVisible();
    expect(await stored(page)).toBe('ok:158');
  });

  test('arrêt pendant l’ouverture du micro : écoute interrompue sans message, micro libéré', async ({ page }) => {
    await fakeDevice(page, { withTrack: deaf, withoutTrack: deaf, brand: 'Google Chrome' });
    await page.addInitScript(() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => { await new Promise((resolve) => { window.setTimeout(resolve, 1500); }); return open(constraints); };
    });
    const card = await openSpeak(page);
    await card.getByRole('button', { name: 'Parler' }).click();
    await expect(card.getByText('Ouverture du micro…')).toBeVisible();
    await card.getByRole('button', { name: 'Arrêter l’écoute' }).click();
    await expect(card.getByRole('button', { name: 'Parler' })).toBeVisible();
    await expect(card.getByRole('alert')).toHaveCount(0);
    await expect.poll(async () => (await probe(page)).mic.stopped, { timeout: 5000 }).toBe(1);
    expect((await probe(page)).starts).toHaveLength(0);
  });
});

for (const [name, userAgent] of [['Android', ANDROID], ['iPhone', IPHONE]] as const) {
  test.describe(name, () => {
    test.use({ userAgent });

    test('la reconnaissance du système ouvre seule le micro : l’application n’en ouvre pas un second', async ({ page }) => {
      await fakeDevice(page, { withTrack: deaf, withoutTrack: [{ results: [{ at: 300, segments: [{ text: 'TARGET', final: true }] }], endAt: 600 }] });
      const card = await openSpeak(page);
      await card.getByRole('button', { name: 'Parler' }).click();
      await expect(card.getByText('Bien prononcé !')).toBeVisible();
      const { mic, starts } = await probe(page);
      expect(mic.calls).toBe(0);
      expect(starts[0].track).toBeNull();
    });
  });
}

test.describe('navigateur sans reconnaissance vocale', () => {
  /** Écoute suivie de l'alphabet : sans reconnaissance, le micro vérifie seulement que l'élève répète. */
  async function openAlphabet(page: Page, amplitude: number) {
    await fakeDevice(page, { withTrack: deaf, withoutTrack: deaf, amplitude, voiceSeconds: 60 });
    await page.addInitScript(() => {
      const scope = window as unknown as Record<string, unknown>;
      delete scope.SpeechRecognition;
      delete scope.webkitSpeechRecognition;
    });
    await page.goto(`/espace/bibliotheque/${A1}/a1-hallo-aussprache?as=eleve-autonome&reset=1`);
    const card = page.locator('.fl-card.is-letters');
    await expect(card).toHaveClass(/is-ready/);
    const practice = card.getByRole('region', { name: 'À vous : prononcez chaque lettre' });
    await expect(practice.getByText('Votre navigateur ne reconnaît pas la parole : nous vérifions que vous répétez à voix haute.')).toBeVisible();
    await practice.getByRole('button', { name: 'Commencer' }).click();
    return practice;
  }

  test('voix faible : la répétition est entendue', async ({ page }) => {
    const practice = await openAlphabet(page, 0.01);
    await expect(practice.locator('.fl-practice-count')).toHaveText('2/26', { timeout: 30_000 });
    // Un micro par lettre, libéré à chaque fois.
    const { mic } = await probe(page);
    expect(mic.calls).toBeGreaterThanOrEqual(2);
    expect(mic.stopped).toBeGreaterThanOrEqual(2);
  });

  test('silence : l’élève est invité à se rapprocher du micro, pas à parler fort', async ({ page }) => {
    const practice = await openAlphabet(page, 0);
    await expect(practice.getByText('Nous ne vous avons pas entendu. Rapprochez-vous du micro et réessayez, d’une voix normale.')).toBeVisible({ timeout: 30_000 });
    await expect(practice.locator('.fl-practice-count')).toHaveText('0/26');
  });
});

test('où la piste est donnée à la reconnaissance : Chromium d’ordinateur dès la version 135', () => {
  expect(recognitionAcceptsTrack(DESKTOP, 0)).toBe(true);
  expect(recognitionAcceptsTrack(DESKTOP.replace('Chrome/158', 'Chrome/158.0.0.0 Safari/537.36 Edg/158'), 0)).toBe(true);
  expect(recognitionAcceptsTrack(DESKTOP.replace('Chrome/158', 'Chrome/134'), 0)).toBe(false);
  expect(recognitionAcceptsTrack(ANDROID, 5)).toBe(false);
  expect(recognitionAcceptsTrack(IPHONE, 5)).toBe(false);
  // Safari de Mac, iPad qui se présente comme un Mac, Firefox : pas de piste.
  expect(recognitionAcceptsTrack('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15', 0)).toBe(false);
  expect(recognitionAcceptsTrack('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36', 5)).toBe(false);
  expect(recognitionAcceptsTrack('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0', 0)).toBe(false);
});

test('mesure de la voix : voix faible repérée au-dessus du bruit, amplification bornée, élève qui parle dès l’ouverture', () => {
  // Pièce calme (bruit 0,0004), puis voix faible (0,004, dix fois le bruit) en syllabes de 160 ms séparées de 80 ms.
  const quiet = new VoiceMeter();
  let now = 0;
  const feed = (meter: VoiceMeter, level: number, ticks: number) => {
    let voiced = 0;
    for (let tick = 0; tick < ticks; tick++) { now += 40; if (meter.push(level, now, 0.04)) voiced += 1; }
    return voiced;
  };
  expect(feed(quiet, 0.0004, 12)).toBe(0);
  expect(quiet.gain()).toBe(4);
  let voiced = 0;
  for (let syllable = 0; syllable < 8; syllable++) { voiced += feed(quiet, 0.004, 4); feed(quiet, 0.0004, 2); }
  expect(voiced).toBe(32);
  expect(quiet.voiced).toBeCloseTo(1.28, 2);
  // 0,1 visé / 0,004 mesuré = 25 : borné à 16.
  expect(quiet.gain()).toBe(16);

  // Voix normale (0,08) : amplification légère, jamais sous 1 pour une voix forte (0,3).
  const normal = new VoiceMeter();
  feed(normal, 0.0004, 5);
  feed(normal, 0.08, 10);
  expect(normal.gain()).toBeCloseTo(1.25, 1);
  feed(normal, 0.3, 20);
  expect(normal.gain()).toBe(1);

  // Élève qui parle déjà à l'ouverture : sa voix n'est pas prise pour le bruit ambiant.
  const early = new VoiceMeter();
  expect(feed(early, 0.02, 10)).toBe(10);

  // Bruit constant plus fort (ventilateur, 0,006) : pas de voix ; la voix à 0,03 en ressort.
  const noisy = new VoiceMeter();
  feed(noisy, 0.006, 40);
  const before = noisy.voiced;
  expect(feed(noisy, 0.006, 25)).toBe(0);
  expect(noisy.voiced).toBe(before);
  expect(feed(noisy, 0.03, 5)).toBe(5);
});
