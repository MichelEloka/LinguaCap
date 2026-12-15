import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spokenParts, speechScore } from '../src/features/speech/speech-match';
import { checkLine, letterHeard } from '../src/features/pilot/follow-speech';

// Répétition orale : la comparaison tolérante de la parole de l'interface (repère des mots, simulateur, écoute suivie)
// donne exactement les scores du serveur, sur les cas partagés de contracts/speech-scoring.json (SpeechMatchTest).
const appRoot = fileURLToPath(new URL('..', import.meta.url));
const shared = JSON.parse(readFileSync(join(appRoot, '..', 'contracts', 'speech-scoring.json'), 'utf8')) as {
  cases: { note: string; accept: string[]; transcripts: string[]; score: number; transcript: string }[];
};

test('les scores de la parole sont ceux du serveur', () => {
  expect(shared.cases.length).toBeGreaterThanOrEqual(40);
  for (const item of shared.cases) {
    expect(speechScore(item.accept, item.transcripts), item.note).toEqual({ score: item.score, transcript: item.transcript });
  }
});

test('le repère des mots distingue juste, approché et manqué', () => {
  const statuses = (target: string, heard: string) => spokenParts(target, [heard]).parts
    .filter((part) => part.status !== null).map((part) => `${part.part}:${part.status}`);
  expect(statuses('Ich habe Kopfschmerzen.', 'ich habe Kopf schmerzen')).toEqual(['Ich:ok', 'habe:ok', 'Kopfschmerzen.:ok']);
  expect(statuses('Ich wohne jetzt in Berlin.', 'ich wohne jetzt im Berlin')).toEqual(['Ich:ok', 'wohne:ok', 'jetzt:ok', 'in:near', 'Berlin.:ok']);
  expect(statuses('Ich heiße Jana.', 'ich heiße')).toEqual(['Ich:ok', 'heiße:ok', 'Jana.:missed']);
  expect(statuses('Guten Tag!', 'gute Tag')).toEqual(['Guten:close', 'Tag!:ok']);
});

test('écoute suivie : réplique répétée avec la tolérance de la parole, lettres par leur nom', () => {
  expect(checkLine('Wie schreibt man das?', ['wie schreibt Mann dass']).passed).toBe(true);
  expect(checkLine('Ich habe Kopfschmerzen.', ['äh ich habe ich habe Kopfschmerzen']).score).toBe(1);
  expect(checkLine('Ich habe Kopfschmerzen.', ['Kopfschmerzen']).passed).toBe(false);
  expect(checkLine('L – I – N – A', ['el i en a']).passed).toBe(true);
  expect(letterHeard('E', ['ee'])).toBe(true);
  expect(letterHeard('B', ['Bee'])).toBe(true);
  expect(letterHeard('B', ['de'])).toBe(false);
});
