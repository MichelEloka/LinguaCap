import { expect as baseExpect, test } from '@playwright/test';
import {
  activeUnit, alignUnits, envelope, ENVELOPE_STEP, followScript, speechRegions, type FollowMode, type Segment,
} from '../src/features/pilot/follow-timing';
import { SPOKEN_RATE, spokenSamples } from '../src/integration/mock-api';

// Écoute suivie (follow-timing.ts) : découpage des transcriptions en unités (lettres, éléments d'une liste, répliques),
// zones de parole d'une enveloppe, rapprochement des zones et des unités (refus sans correspondance sûre), unité active
// pendant la lecture. Puis, sur le simulateur (`npm run dev:mock`, port 5191), les sons de leçon synthétiques du module
// « a1-hallo » (bibliothèque) décodés par le navigateur et alignés unité par unité, au rythme prévu par le simulateur.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const ALPHABET = 'A, B, C, D, E, F, G\nH, I, J, K, L, M, N\nO, P, Q, R, S, T, U\nV, W, X, Y, Z';
const DIALOGUE = 'Frau Weber : Guten Morgen! Ich bin Frau Weber, Ihre Lehrerin. Wie heißen Sie?\nAnna : Guten Morgen! Ich heiße Anna Rossi.\n'
  + 'Frau Weber : Woher kommen Sie, Frau Rossi?\nAnna : Ich komme aus Italien, aus Mailand. Aber ich wohne jetzt hier in Würzburg.\n'
  + 'Jonas : Hallo Anna! Ich bin Jonas. Ich komme aus Frankreich.\nAnna : Hallo Jonas! Freut mich. Wie geht\'s?\nJonas : Gut, danke! Und dir?\n'
  + 'Anna : Auch gut, danke.';
const WIE_GEHTS = 'Wie geht’s?\nWie geht es Ihnen?\nPositive Reaktionen\nSehr gut, danke!\nEs geht mir gut.\nEs geht mir prima.\nAusgezeichnet!\n'
  + 'Toll!\nWunderbar!\nNegative Reaktionen\nWas ist los?\nEs geht mir nicht so gut.\nEs geht mir schlecht.\nIch fühle mich schlecht.\n'
  + 'Ich bin müde.\nIch bin krank.\nIch habe Kopfschmerzen.';

/**
 * Rythme des sons synthétiques du simulateur (mock-api, `spokenSamples`) : 0,3 s de silence, puis (poids + 3) × 0,07 s de
 * parole par unité, 0,2 s de pause à chaque signe de ponctuation d'une unité, 0,45 s entre deux unités d'une ligne et 0,9 s
 * entre deux lignes. Début et fin prévus de chaque unité.
 */
function plannedUnits(transcript: string): Segment[] {
  const units = followScript(transcript)?.units ?? [];
  let cursor = 0.3;
  return units.map((unit, index) => {
    if (index) cursor += unit.row === units[index - 1].row ? 0.45 : 0.9;
    const start = cursor;
    cursor += (unit.weight + 3) * 0.07 + (unit.text.split(/(?<=[.!?,;:])\s+/).length - 1) * 0.2;
    return { start, end: cursor };
  });
}

/** Enveloppe synthétique au pas de 20 ms : souffle `floor` partout, `level` sur chaque zone [début, fin[ (secondes). */
function envelopeOf(zones: [number, number][], total: number, level = 0.2, floor = 0.002): Float32Array {
  const env = new Float32Array(Math.round(total / ENVELOPE_STEP)).fill(floor);
  for (const [start, end] of zones) env.fill(level, Math.round(start / ENVELOPE_STEP), Math.round(end / ENVELOPE_STEP));
  return env;
}

/** Segments alignés à `tolerance` secondes près des segments prévus, dans l'ordre. */
function expectAligned(segments: Segment[] | null, planned: Segment[], tolerance: number) {
  expect(segments).not.toBeNull();
  expect(segments).toHaveLength(planned.length);
  (segments as Segment[]).forEach((segment, index) => {
    expect(Math.abs(segment.start - planned[index].start), `début de l’unité ${index + 1}`).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(segment.end - planned[index].end), `fin de l’unité ${index + 1}`).toBeLessThanOrEqual(tolerance);
    if (index) expect(segment.start).toBeGreaterThan((segments as Segment[])[index - 1].end);
  });
}

test('followScript : lettres, éléments d’une liste, répliques, traductions et refus', () => {
  const alphabet = followScript(ALPHABET);
  expect(alphabet?.mode).toBe('letters');
  expect(alphabet?.units).toHaveLength(26);
  expect(alphabet?.rows).toBe(4);
  expect(alphabet?.units.map((unit) => unit.text).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  expect(alphabet?.units[7]).toMatchObject({ index: 7, text: 'H', row: 1, weight: 1, speaker: null, gloss: null });
  expect(alphabet?.units[25]).toMatchObject({ text: 'Z', row: 3 });

  const plural = followScript('das Buch, die Bücher');
  expect(plural?.mode).toBe('items');
  expect(plural?.units.map(({ text, weight, row }) => ({ text, weight, row }))).toEqual([
    { text: 'das Buch', weight: 7, row: 0 }, { text: 'die Bücher', weight: 9, row: 0 }]);
  // Une ligne découpée suffit : les autres lignes restent d'un bloc.
  const mixed = followScript('Singular und Plural\ndas Buch, die Bücher\ndas Haus, die Häuser.');
  expect(mixed?.mode).toBe('items');
  expect(mixed?.units.map(({ text, row }) => ({ text, row }))).toEqual([{ text: 'Singular und Plural', row: 0 },
    { text: 'das Buch', row: 1 }, { text: 'die Bücher', row: 1 }, { text: 'das Haus', row: 2 }, { text: 'die Häuser', row: 2 }]);
  // Pas une liste : une phrase avec une virgule (élément de plus de trois mots), une exclamation ou une question, plusieurs
  // phrases.
  expect(followScript('Ich komme aus Italien, aus Mailand.\nIch wohne in Würzburg.')?.mode).toBe('lines');
  const replies = followScript(WIE_GEHTS);
  expect(replies?.mode).toBe('lines');
  expect(replies?.units).toHaveLength(17);
  expect(replies?.units[3].text).toBe('Sehr gut, danke!');
  expect(followScript('Noch einmal, bitte. Langsam, bitte.\nWie bitte, wo?')?.units.map((unit) => unit.text))
    .toEqual(['Noch einmal, bitte. Langsam, bitte.', 'Wie bitte, wo?']);
  // Suivi ligne par ligne imposé.
  const lines = followScript('das Buch, die Bücher\ndas Haus, die Häuser', false);
  expect(lines?.mode).toBe('lines');
  expect(lines?.units.map((unit) => unit.text)).toEqual(['das Buch, die Bücher', 'das Haus, die Häuser']);

  const dialogue = followScript(DIALOGUE);
  expect(dialogue?.mode).toBe('lines');
  expect(dialogue?.units).toHaveLength(8);
  expect(dialogue?.units.map((unit) => unit.speaker)).toEqual(['Frau Weber', 'Anna', 'Frau Weber', 'Anna', 'Jonas', 'Anna', 'Jonas', 'Anna']);
  expect(dialogue?.units[1]).toMatchObject({ text: 'Guten Morgen! Ich heiße Anna Rossi.', row: 1, weight: 28, gloss: null });

  // Traduction des niveaux B (« [fr] », « [fr?] ») : ni affichée dans la réplique, ni comptée dans sa durée.
  const glossed = followScript('Lena : Ich arbeite im Büro. [fr] Je travaille au bureau.\nTom : Wirklich? [fr?] Vraiment ?');
  expect(glossed?.units.map(({ speaker, text, gloss, weight }) => ({ speaker, text, gloss, weight }))).toEqual([
    { speaker: 'Lena', text: 'Ich arbeite im Büro.', gloss: 'Je travaille au bureau.', weight: 16 },
    { speaker: 'Tom', text: 'Wirklich?', gloss: 'Vraiment ?', weight: 8 },
  ]);

  // Moins de deux unités : rien à suivre.
  for (const transcript of [null, undefined, '', '  \n \n', 'Hallo!', 'Guten Tag! [fr] Bonjour !']) expect(followScript(transcript)).toBeNull();

  // Un titre en majuscules n'est pas un nom de personne.
  const titled = followScript('ANNA : Guten Tag!\nSZENE EINS : im Café');
  expect(titled?.units.map(({ speaker, text }) => ({ speaker, text }))).toEqual([
    { speaker: null, text: 'ANNA : Guten Tag!' }, { speaker: null, text: 'SZENE EINS : im Café' }]);
});

test('speechRegions : seuil, pauses minimales et sursauts ignorés', () => {
  expect(speechRegions(new Float32Array(0))).toEqual([]);
  expect(speechRegions(new Float32Array(100))).toEqual([]);
  // Deux rafales séparées de 0,4 s, une troisième collée à 0,08 s (moins que la pause minimale), un sursaut de 20 ms.
  const env = envelopeOf([[0.3, 0.9], [1.3, 1.8], [1.88, 2.4], [3.0, 3.02]], 3.6);
  const regions = speechRegions(env);
  expect(regions).toHaveLength(2);
  expect(regions[0].start).toBeCloseTo(0.3, 5);
  expect(regions[0].end).toBeCloseTo(0.9, 5);
  expect(regions[1].start).toBeCloseTo(1.3, 5);
  expect(regions[1].end).toBeCloseTo(2.4, 5);
});

test('alignUnits : rafales régulières de l’alphabet, une zone par lettre', () => {
  const planned = plannedUnits(ALPHABET);
  const env = envelopeOf(planned.map(({ start, end }) => [start, end]), planned[planned.length - 1].end + 0.6);
  const regions = speechRegions(env);
  expect(regions).toHaveLength(26);
  const weights = (followScript(ALPHABET)?.units ?? []).map((unit) => unit.weight);
  expectAligned(alignUnits(regions, weights), planned, ENVELOPE_STEP);
});

test('alignUnits : répliques coupées de pauses internes plus courtes que les pauses entre répliques', () => {
  const script = followScript('Anna : Guten Morgen! Ich heiße Anna, und du?\nJonas : Hallo!\nAnna : Woher kommst du? Aus Frankreich? Aus Belgien?');
  const weights = (script?.units ?? []).map((unit) => unit.weight);
  expect(weights).toEqual([28, 5, 36]);
  // Durées réelles écartées de la durée attendue (+20 %, -15 %, +5 %), pauses internes de 0,25 s, 0,7 s entre répliques.
  const zones: [number, number][] = [];
  const lines: Segment[] = [];
  let cursor = 0.4;
  [[1.2, [0.4, 0.4, 0.2]], [0.85, [1]], [1.05, [0.35, 0.35, 0.3]]].forEach(([scale, parts], line) => {
    const total = (weights[line] + 3) * 0.07 * (scale as number);
    const start = cursor;
    (parts as number[]).forEach((share, part) => {
      if (part) cursor += 0.25;
      zones.push([cursor, cursor + total * share]);
      cursor += total * share;
    });
    lines.push({ start, end: cursor });
    cursor += 0.7;
  });
  const regions = speechRegions(envelopeOf(zones, cursor + 0.5));
  expect(regions).toHaveLength(7);
  expectAligned(alignUnits(regions, weights), lines, ENVELOPE_STEP);
});

test('alignUnits : refus sans correspondance sûre', () => {
  const three: Segment[] = [{ start: 0.3, end: 1.8 }, { start: 2.4, end: 3.9 }, { start: 4.5, end: 6.0 }];
  expect(alignUnits(three, [10, 10, 10])).toHaveLength(3);
  // Une unité qui devrait durer dix fois moins que les autres, face à trois zones égales.
  expect(alignUnits(three, [1, 40, 40])).toBeNull();
  // Une zone dix fois plus courte que les autres pour trois unités de même longueur.
  expect(alignUnits([{ start: 0.3, end: 0.45 }, { start: 1.0, end: 2.5 }, { start: 3.1, end: 4.6 }], [10, 10, 10])).toBeNull();
  // Moins de zones que d'unités, ou moins de deux unités.
  expect(alignUnits(three.slice(0, 2), [10, 10, 10])).toBeNull();
  expect(alignUnits(three, [10])).toBeNull();
  expect(alignUnits([], [])).toBeNull();
});

test('activeUnit : avant le début, entre deux unités, après la fin', () => {
  const segments: Segment[] = [{ start: 0.5, end: 1.0 }, { start: 1.5, end: 2.2 }, { start: 3.0, end: 3.4 }];
  expect(activeUnit(segments, 0)).toBe(-1);
  expect(activeUnit(segments, 0.4)).toBe(-1);
  expect(activeUnit(segments, 0.43)).toBe(0); // 80 ms d'avance
  expect(activeUnit(segments, 0.8)).toBe(0);
  expect(activeUnit(segments, 1.2)).toBe(0); // pause : la dernière unité commencée reste active
  expect(activeUnit(segments, 1.45)).toBe(1);
  expect(activeUnit(segments, 2.9)).toBe(1);
  expect(activeUnit(segments, 3.2)).toBe(2);
  expect(activeUnit(segments, 3.4 + 1.1)).toBe(2);
  expect(activeUnit(segments, 3.4 + 1.3)).toBe(-1); // plus de 1,2 s après la fin
  expect(activeUnit([], 1)).toBe(-1);
});

test('son synthétique du simulateur : les échantillons s’alignent au rythme prévu', () => {
  for (const transcript of [ALPHABET, DIALOGUE, WIE_GEHTS, 'das Heimweh\nhistorisch\ndie Hälfte\ndas Haus']) {
    const samples = spokenSamples(transcript);
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak).toBeGreaterThan(0.2);
    expect(peak).toBeLessThan(0.45);
    const weights = (followScript(transcript)?.units ?? []).map((unit) => unit.weight);
    expectAligned(alignUnits(speechRegions(envelope(samples, SPOKEN_RATE)), weights), plannedUnits(transcript), 0.05);
  }
  // Même transcription, même son.
  expect(spokenSamples(ALPHABET)).toEqual(spokenSamples(ALPHABET));
});

interface DecodedSound { id: string; position: number; caption: string | null; mode: FollowMode | null; units: number; segments: Segment[] | null; transcript: string; duration: number }

test('simulateur : les sons de leçon d’« a1-hallo » se décodent et s’alignent unité par unité', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/espace?as=eleve-suivi&reset=1');
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  const sounds = await page.evaluate(async () => {
    // Modules servis par Vite (même instance que l'application) ; chemins en variables pour le typage des recettes.
    const simulator = '/src/integration/mock-api.ts';
    const follow = '/src/features/pilot/follow-timing.ts';
    const api = await import(simulator) as { mockRequest: <T>(path: string, token?: string) => Promise<T> };
    const timing = await import(follow) as typeof import('../src/features/pilot/follow-timing');
    type Activity = { transcript: string | null; placements: { position: number; usage: string; questionId: string | null; caption: string | null; url: string | null }[] };
    const context = new AudioContext();
    const found: DecodedSound[] = [];
    for (const id of ['a1-hallo-aussprache', 'a1-hallo-dialog', 'a1-hallo-begruessungen']) {
      const activity = await api.mockRequest<Activity>(`/learning/library/b1000000-0000-4000-8000-0000000000a1/activities/${id}`, 'mock-eleve-suivi');
      // Transcription de l'activité : celles des sons, dans l'ordre, séparées par une ligne vide (comme l'import).
      const blocks = (activity.transcript ?? '').split('\n\n');
      const audio = activity.placements.filter((placement) => placement.usage === 'audio' && !placement.questionId);
      for (const [index, placement] of audio.entries()) {
        const buffer = await context.decodeAudioData(await (await fetch(placement.url as string)).arrayBuffer());
        const script = timing.followScript(blocks[index]);
        const regions = timing.speechRegions(timing.envelope(buffer.getChannelData(0), buffer.sampleRate));
        found.push({ id, position: placement.position, caption: placement.caption, mode: script?.mode ?? null, units: script?.units.length ?? 0,
          segments: timing.alignUnits(regions, (script?.units ?? []).map((unit) => unit.weight)), transcript: blocks[index] ?? '', duration: buffer.duration });
      }
      if (audio.length !== blocks.length) found.push({ id, position: -1, caption: 'transcriptions et sons en nombre différent', mode: null, units: 0, segments: null, transcript: '', duration: 0 });
    }
    await context.close();
    return found;
  });

  expect(sounds.map(({ id, position, mode, units }) => ({ id, position, mode, units }))).toEqual([
    { id: 'a1-hallo-aussprache', position: 1, mode: 'letters', units: 26 },
    ...[2, 3, 4, 5, 6].map((position) => ({ id: 'a1-hallo-aussprache', position, mode: 'lines', units: 4 })),
    { id: 'a1-hallo-dialog', position: 1, mode: 'lines', units: 8 },
    { id: 'a1-hallo-begruessungen', position: 1, mode: 'lines', units: 14 },
    { id: 'a1-hallo-begruessungen', position: 2, mode: 'lines', units: 17 },
  ]);
  expect(sounds[0].caption).toBe('Das Alphabet (voix native)');
  expect(sounds[0].transcript).toBe(ALPHABET);
  expect(sounds[6].transcript).toBe(DIALOGUE);
  // Alphabet : 26 segments dans l'ordre, chacun sur sa lettre ; puis chaque son, unité par unité.
  for (const sound of sounds) expectAligned(sound.segments, plannedUnits(sound.transcript), 0.05);
  expect(sounds[0].duration).toBeCloseTo(plannedUnits(ALPHABET)[25].end + 0.6, 1);
});
