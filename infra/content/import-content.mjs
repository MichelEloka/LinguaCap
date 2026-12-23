#!/usr/bin/env node
// Import des parcours (DEV-093, DEV-095 ; niveaux de content/de : A1, A2, B1…) par l'API publique, avec un compte autorisé à
// éditer le catalogue : le niveau du catalogue est aligné sur le bloc « catalogue » de level.json (format 5 : titre,
// description, position, prérequis ; créé s'il manque, avec un compte administrateur), les sons et images sont déposés
// dans la médiathèque (réutilisés s'ils n'ont pas changé), puis le brouillon du niveau reçoit modules, diagnostic, bilan
// et examen blanc ; il est publié si --publish est demandé et que le contrôle passe.
// Avec --placement, c'est le test de niveau (content/de/placement/placement.json) qui est importé de la même façon :
// sons d'écoute déposés, brouillon de la banque enregistré, contrôlé, puis publié avec ses médias.
//
// Usage :
//   node infra/content/import-content.mjs --dry-run [--placement]
//   node infra/content/import-content.mjs --api https://linguaklar.emichfer.org/api/v1 \
//     --supabase https://<projet>.supabase.co --publishable-key <clé publique> --email <adresse> [--level b1] [--publish]
//   node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --placement [--publish]
// Avec --films, ce sont les films du Ciné-club (content/<langue>/cine/<filmId>.json, build-cine.mjs) : document enregistré
// par PUT /catalogue/films/{id}, publié si --publish ; --film <id> en choisit un, --force écrase un film modifié dans
// l'éditeur depuis le dernier import (sinon l'import s'arrête) :
//   node infra/content/import-content.mjs --dry-run --films [--film nicos-weg-a1]
//   node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --films [--publish] [--force]
// Avec --bank entrainement|certification, ce sont les banques de l'espace exercices (format 6, build-exercices.mjs) :
// content/de-entrainement (versions de genre practice) ou content/de-certification (genre certification), un brouillon du
// genre par niveau, publié si --publish (le catalogue refuse tant que le niveau n'a pas de cours publié) ; le niveau du
// catalogue n'est pas modifié. --content <racine> lit une autre racine du même genre (banque d'essai de la recette).
//   node infra/content/import-content.mjs --dry-run --bank entrainement [--level a1] [--content content/exercices/essai/de-entrainement]
//   node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --bank certification [--publish]
// Avec --bank examens, ce sont les examens de passage (EVO-017, genre exam, build-exercices.mjs --kind examen) :
// content/de-examens, un brouillon par niveau qui ne contient que ses variantes (ni module, ni activité), publié si
// --publish (trois variantes au moins, niveau doté d'un cours publié) ; examens d'essai : --content content/examens/essai/de-examens.
//   node infra/content/import-content.mjs --dry-run --bank examens [--level b1] [--content content/examens/essai/de-examens]
//   node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --bank examens [--publish]
// Avec --bank blancs, ce sont les examens blancs (EVO-018, EVO-020, genre mock, build-exercices.mjs --kind blanc) :
// content/de-blancs, un brouillon par niveau qui regroupe les sujets de tous ses formats (Goethe, telc, ÖSD), chacun avec
// son descripteur de format ; publié si --publish (niveau doté d'un cours publié) ; essai : --content content/blancs/essai/de-blancs.
//   node infra/content/import-content.mjs --dry-run --bank blancs [--level a1] [--content content/blancs/essai/de-blancs]
//   node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --bank blancs [--publish]
// Avec --quiz, ce sont les banques de quiz LinguaKlar (EVO-156, content/de-quiz/<niveau>.json, build-quiz.mjs ; format et
// règles : content/quiz/README.md) : chaque document part à POST /catalogue/quiz-banks/import, qui le contrôle et ne
// change rien s'il est identique à la version publiée ou au brouillon ; brouillon enregistré, publié avec --publish (banque
// complète seulement). --dry-run : contrôle local, sans appel ; --server-dry-run : essai à blanc par le catalogue (rien
// n'est écrit) ; --replace-draft remplace un brouillon modifié dans l'éditeur (sinon l'import s'arrête pour ce niveau).
// Avec --content-key, l'import se fait avec la clé de contenu lue dans la variable LINGUACAP_CONTENT_KEY (jamais sur la
// ligne de commande ; créée par le responsable, voir content/quiz/README.md), sans compte ni mot de passe.
//   node infra/content/import-content.mjs --dry-run --quiz [--level a1]
//   node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --quiz [--level b1] [--publish]
//   node infra/content/import-content.mjs --api … --quiz --content-key [--server-dry-run] [--publish] [--replace-draft]
// Le mot de passe est demandé sans écho (ou LINGUACAP_PASSWORD) ; LINGUACAP_TOKEN permet de fournir un jeton de session.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { consigneFields } from './consignes-lib.mjs';
import {
  BANKS, allMedia, audioFile, audioManifest, availableLevels, bankOf, contentDir, creditOf, imageFile, levelFormat, levelKind, loadLevel,
  loadPlacement, mediaDirectories, placementMedia, questionType, root, transcriptOf,
} from './content-lib.mjs';
import { builtQuizLevels, checkBank, loadQuizBank, structureErrors } from './quiz-lib.mjs';

/** Taille maximale d'un document envoyé (passerelle, catalogue et importeur : 2 Mo), signalée à 85 % (1,7 Mo). */
export const MAX_BODY = 2 * 1024 * 1024;
const WARN_BODY = MAX_BODY * 0.85;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Titre de l'élément de médiathèque : titre du contenu suivi de sa clé, unique et retrouvable. */
export function assetTitle(media) {
  const suffix = ` [${media.key}]`;
  return media.title.trim().slice(0, 120 - suffix.length).trim() + suffix;
}

/** Fichier préparé d'un média : <racine>/media/audio/<clé>.mp3 ou <racine>/media/images/<clé>.png|jpg (content/de par défaut). */
function mediaFile(media, base = contentDir) {
  const directories = mediaDirectories(base);
  const file = media.kind === 'audio' ? audioFile(media, directories.audio) : imageFile(media, directories.images);
  const mimeType = media.kind === 'audio' ? 'audio/mpeg' : file.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
  return { file, mimeType };
}

/**
 * Clé de correction d'une question typée (format 4), champs propres au type seulement :
 * fill {text, blanks}, order {answers}, match {pairs}, dictation {accept, showWordCount}, speak {text, accept, threshold}.
 */
export function questionSpec(question) {
  switch (questionType(question)) {
    case 'fill':
      return { text: question.text, blanks: (question.blanks ?? []).map((blank) => ({
        id: String(blank.id), accept: blank.accept, size: blank.size ?? null,
        ...(blank.hint ? consigneFields('hint', blank.hint) : { hint: null }) })) };
    case 'order':
      return { answers: question.answers };
    case 'match':
      return { pairs: (question.pairs ?? []).map((pair) => ({ left: pair.left, right: pair.right })) };
    case 'dictation':
      return { accept: question.accept, showWordCount: question.showWordCount ?? true };
    case 'speak':
      return { text: question.text, accept: question.accept ?? [question.text], threshold: question.threshold ?? null };
    default:
      return null;
  }
}

/**
 * Son d'une entrée de vocabulaire : segment de la ligne dans le son du lexique (manifeste de synthesize-v3.py), avec
 * l'élément de médiathèque déposé. null tant que le son ou ses segments manquent.
 */
function vocabularyAudio(entry, assets, manifest) {
  if (!entry.audio) return null;
  const asset = assets.get(entry.audio.media);
  const segment = manifest?.[entry.audio.media]?.segments?.[entry.audio.line];
  if (!asset || !segment) return null;
  return { assetId: asset.assetId, assetVersion: asset.version, start: segment.start, end: segment.end };
}

/**
 * Document de version attendu par PUT /catalogue/versions/{id}, les médias étant résolus en (assetId, version).
 * Au format 4, les questions portent leur type, leur explication et leur clé (spec), les choix leur retour, les
 * activités « mission » leur mission et les modules leur vocabulaire (segments du son du lexique, d'après manifest).
 * Au format 5, une mission porte sa grille (criteria) : envoyée seulement si elle n'est pas vide, pour qu'un catalogue
 * antérieur reste compatible avec les niveaux A1 et A2.
 * Consignes en allemand (EVO-128, consignes-lib.mjs) : chaque consigne est envoyée en français (prompt, hint, title,
 * description, instructions) avec, s'il y en a une, sa version allemande (promptDe, hintDe, titleDe, descriptionDe,
 * instructionsDe) : marqueur « allemand [fr] français » des niveaux B séparé, ou dictionnaire content/i18n/consignes-de.
 * Le catalogue doit connaître ces champs (EVO-128) : un catalogue antérieur, qui lit strictement, les refuse.
 * Au format 6 (banques), modules et activités portent en plus leurs métadonnées practice (plan P2 §7.4) : module
 * { skill } ou { skill: 'certification', model, passPercent, sections }, activité { tags, difficulty, section?, teil?,
 * maxPoints? } ; ni diagnostic ni évaluations ; le document porte le genre (kind) de la version visée. Les documents des
 * formats antérieurs sont inchangés.
 * Une banque d'examens (genre exam, EVO-017) n'envoie que ses variantes (VersionDocument.ExamVariant et ExamPart) :
 * { number, title, description, sections, parts: [{ id, section, teil, maxPoints, competence, mode, title, instructions,
 * questions, criteria, placements }] } ; ni module, ni diagnostic, ni évaluation. estimatedMinutes, production (bornes),
 * key et label des variantes restent locaux (rappelés dans instructions pour les bornes).
 * Une banque d'examens blancs (genre mock, EVO-018 et EVO-020) envoie de même ses sujets, avec en plus le descripteur de
 * format du sujet (format : { family, id, label, prepares, order, skills, scoring, oral, mention }), la compétence notée
 * de chaque partie (skill) et la liste partagée d'une partie de format « liste » (sharedOptions : [{ id, label }], 4 à
 * 15 choix, que chacune de ses questions reprend). Clé (<niveau>-m<n>), libellé (« Sujet n ») et durées restent locaux.
 */
export function buildDocument(level, assets, { manifest = {} } = {}) {
  const v4 = levelFormat(level) >= 4;
  const bank = levelFormat(level) >= 6;
  const media = new Map(allMedia(level).map((item) => [item.key, item]));
  const placement = (item) => {
    const target = media.get(item.media);
    const asset = assets.get(item.media);
    if (!target || !asset) throw new Error(`Média ${item.media} non résolu.`);
    const illustration = item.usage === 'illustration';
    return {
      assetId: asset.assetId, assetVersion: asset.version, usage: item.usage,
      alt: illustration && !item.decorative ? (item.alt ?? target.alt ?? '').trim() : '',
      caption: item.caption?.trim() || null,
      transcriptVisibility: item.transcriptVisibility ?? 'hidden',
      decorative: Boolean(item.decorative), questionId: item.questionId ?? null, optionId: item.optionId ?? null,
    };
  };
  const questions = (list, diagnostic = false) => (list ?? []).map((question) => {
    const options = (question.options ?? []).map((option) => ({ id: option.id, label: option.label, correct: option.correct,
      ...(v4 && option.feedback ? { feedback: option.feedback } : {}) }));
    if (!v4) return { id: question.id, prompt: question.prompt, moduleRef: diagnostic ? question.moduleRef : null, options };
    const type = questionType(question);
    return {
      id: question.id, type, ...consigneFields('prompt', question.prompt), moduleRef: diagnostic ? question.moduleRef : null,
      explanation: question.explanation?.trim() || null, options: type === 'choice' ? options : [], spec: questionSpec(question),
    };
  });
  // Transcription de l'activité : celle des sons qui y sont placés, à lire selon la visibilité choisie. Les sons des
  // questions dictation et speak n'y figurent pas : la phrase dictée ne doit pas être lisible avant la réponse.
  const transcript = (activity) => {
    if (activity.lesson?.transcript) return activity.lesson.transcript;
    const hidden = new Set((activity.questions ?? []).filter((question) => ['dictation', 'speak'].includes(questionType(question)))
      .map((question) => question.id));
    const keys = [...new Set((activity.placements ?? [])
      .filter((item) => item.usage === 'audio' && !(item.questionId && hidden.has(item.questionId))).map((item) => item.media))];
    return keys.length ? keys.map((key) => transcriptOf(media.get(key))).join('\n\n') : null;
  };
  if (levelKind(level) === 'exam' || levelKind(level) === 'mock') {
    // Examen blanc (genre mock) : chaque sujet porte son descripteur de format, chaque partie sa compétence notée (skill)
    // et, pour une partie de format « liste », sa liste partagée (sharedOptions), reprise par chacune de ses questions.
    const mock = levelKind(level) === 'mock';
    return {
      kind: levelKind(level), settings: level.settings, diagnostic: null, modules: [], assessments: [],
      variants: (level.variants ?? []).map((variant) => ({
        number: variant.number, title: variant.title, description: variant.description ?? '',
        ...(mock ? { format: variant.format } : {}),
        sections: (variant.sections ?? []).map(({ section, label, minutes, maxPoints, passPercent, strategies }) =>
          ({ section, label, minutes, maxPoints, passPercent, strategies })),
        parts: (variant.parts ?? []).map((part) => ({
          id: part.id, section: part.section, ...(mock ? { skill: part.skill } : {}), teil: part.teil, maxPoints: part.maxPoints,
          competence: part.competence, mode: part.mode, title: part.title,
          ...consigneFields('instructions', part.instructions, { lead: 4 }), questions: questions(part.questions),
          criteria: (part.criteria ?? []).map(({ id, label, maxPoints }) => ({ id, label, maxPoints })),
          placements: (part.placements ?? []).map(placement),
          ...(mock && part.sharedOptions ? { sharedOptions: part.sharedOptions.map(({ id, label }) => ({ id, label })) } : {}),
        })),
      })),
    };
  }
  return {
    // Banque : genre de la version visée, vérifié par le catalogue (409 si le brouillon est d'un autre genre).
    ...(bank ? { kind: levelKind(level) } : {}),
    settings: level.settings,
    diagnostic: level.diagnostic ? {
      title: level.diagnostic.title, description: level.diagnostic.description ?? '',
      questions: questions(level.diagnostic.questions, true),
    } : null,
    modules: level.modules.map((module) => ({
      id: module.id, title: module.title, objective: module.objective, prerequisites: module.prerequisites ?? [],
      activities: module.activities.map((activity) => ({
        id: activity.id, kind: activity.kind, ...consigneFields('title', activity.title), estimatedMinutes: activity.estimatedMinutes,
        competences: activity.competences,
        lesson: {
          title: activity.lesson.title,
          ...(['exercise', 'mission'].includes(activity.kind)
            ? consigneFields('description', activity.lesson.description, { lead: 1 }) : { description: activity.lesson.description }),
          transcript: transcript(activity),
        },
        questions: activity.kind === 'exercise' ? questions(activity.questions) : [],
        placements: (activity.placements ?? []).map(placement),
        ...(bank ? { practice: activity.practice ?? null } : {}),
        ...(v4 ? { mission: activity.kind === 'mission' ? {
          oral: activity.mission?.oral ? { ...consigneFields('prompt', activity.mission.oral.prompt),
            maxSeconds: activity.mission.oral.maxSeconds ?? 120 } : null,
          written: activity.mission?.written ? { ...consigneFields('prompt', activity.mission.written.prompt),
            maxChars: activity.mission.written.maxChars ?? 1500, minWords: activity.mission.written.minWords ?? 0 } : null,
          checklist: activity.mission?.checklist ?? [],
          ...(activity.mission?.criteria?.length ? { criteria: activity.mission.criteria.map(({ id, label, maxPoints }) =>
            ({ id, label, maxPoints })) } : {}),
        } : null } : {}),
      })),
      ...(bank ? { practice: module.practice ?? null } : {}),
      ...(v4 ? { vocabulary: (module.vocabulary ?? []).map((entry) => ({
        id: entry.id, word: entry.word, article: entry.article ?? null, plural: entry.plural ?? null,
        partOfSpeech: entry.partOfSpeech, translation: entry.translation,
        ...(entry.translationEn ? { translationEn: entry.translationEn } : {}), example: entry.example ?? null, note: entry.note ?? null,
        audio: vocabularyAudio(entry, assets, manifest),
      })) } : {}),
    })),
    assessments: (level.assessments ?? []).map((assessment) => ({
      kind: assessment.kind, title: assessment.title, description: assessment.description ?? '',
      parts: assessment.parts.map((part) => ({
        id: part.id, competence: part.competence, mode: part.mode, title: part.title,
        ...consigneFields('instructions', part.instructions, { lead: 4 }),
        questions: questions(part.questions), criteria: part.criteria ?? [], placements: (part.placements ?? []).map(placement),
      })),
    })),
  };
}

/** Banque attendue par PUT /catalogue/placement-tests/{id}, les sons étant résolus en (assetId, version). */
export function buildPlacementDocument(placement, assets) {
  const media = new Map((placement.media ?? []).map((item) => [item.key, item]));
  const support = (item) => {
    const target = media.get(item.media);
    const asset = assets.get(item.media);
    if (!target || !asset) throw new Error(`Média ${item.media} non résolu.`);
    const illustration = item.usage === 'illustration';
    return {
      assetId: asset.assetId, assetVersion: asset.version, usage: item.usage,
      alt: illustration && !item.decorative ? (item.alt ?? target.alt ?? '').trim() : null,
      caption: item.caption?.trim() || null, transcriptVisibility: item.transcriptVisibility ?? 'hidden',
      decorative: Boolean(item.decorative),
    };
  };
  return {
    title: placement.title, description: placement.description ?? '',
    tiers: placement.tiers.map((tier) => ({
      code: tier.code, title: tier.title, passPercent: tier.passPercent, minCompetencePercent: tier.minCompetencePercent,
      drawCount: tier.drawCount,
      questions: tier.questions.map((question) => ({
        id: question.id, competence: question.competence, moduleRef: question.moduleRef ?? null, prompt: question.prompt,
        options: question.options.map((option) => ({ id: option.id, label: option.label, correct: option.correct })),
        placements: (question.placements ?? []).map(support),
      })),
    })),
  };
}

/**
 * Appels à l'API avec le jeton de l'éditeur (ou, scheme « ContentKey », la clé de contenu des banques de quiz) ; un statut
 * inattendu interrompt l'import avec le message du service (jamais l'en-tête envoyé).
 */
function apiClient(api, token, scheme = 'Bearer') {
  return async function call(path, { method = 'GET', body, expect = [200, 201] } = {}) {
    const response = await fetch(api + path, {
      method, signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `${scheme} ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!expect.includes(response.status)) {
      throw new Error(`${method} ${path} → HTTP ${response.status} ${payload.code ?? ''} ${payload.message ?? ''}`.trim());
    }
    return payload;
  };
}

/** État local de l'import (identifiants des médias déposés, contenus publiés), un fichier par environnement. */
function importState(statePath) {
  const saved = statePath && existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
  const state = { media: {}, levels: {}, placement: {}, ...saved };
  const save = () => {
    if (!statePath) return;
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify(state, null, 2));
  };
  return { state, save };
}

/**
 * Dépose dans la médiathèque les fichiers d'une liste de médias, en réutilisant ceux qui n'ont pas changé (empreinte de
 * l'état local, sinon titre, taille et type) ; renvoie clé → { assetId, version }. Partagé par les niveaux et le test.
 */
export async function uploadMedia({ call, token, publishable, mediaList, state, save, label, log = console.log, base = contentDir }) {
  const library = await call('/media');
  const byTitle = new Map(library.map((asset) => [asset.title, asset]));
  const assets = new Map();
  const pending = [];
  let reused = 0;
  for (const media of mediaList) {
    const { file, mimeType } = mediaFile(media, base);
    if (!existsSync(file)) throw new Error(`Fichier manquant pour ${media.key} : ${file}`);
    const bytes = readFileSync(file);
    const digest = sha256(bytes);
    const credit = creditOf(media);
    const meta = {
      title: assetTitle(media), source: credit.source, license: credit.license,
      alt: media.kind === 'image' ? media.alt.trim() : null,
      transcript: media.kind === 'audio' ? transcriptOf(media) : null,
    };
    const known = state.media[media.key];
    const existing = (known && library.find((asset) => asset.id === known.assetId)) || byTitle.get(meta.title);
    const latest = existing?.versions?.filter((version) => version.status !== 'retired')
      .sort((left, right) => right.version - left.version)[0];
    const unchanged = existing && latest && (known?.assetId === existing.id && known.sha256 === digest
      ? known.version === latest.version : !known && latest.sizeBytes === bytes.length && latest.mimeType === mimeType);
    if (unchanged) {
      assets.set(media.key, { assetId: existing.id, version: latest.version });
      state.media[media.key] = { assetId: existing.id, version: latest.version, sha256: digest };
      reused++;
      if (existing.alt !== meta.alt || existing.transcript !== meta.transcript || existing.source !== meta.source
          || existing.license !== meta.license || existing.title !== meta.title) {
        await call(`/media/${existing.id}`, { method: 'PUT', body: meta });
      }
      continue;
    }
    pending.push({ media, bytes, digest, mimeType, meta, assetId: existing?.id ?? null });
  }

  // Dépôts en parallèle limité : chaque dépôt est finalisé avant d'en réserver d'autres (20 en attente au plus).
  let uploaded = 0;
  const queue = [...pending];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const reservation = await call('/media/uploads', { method: 'POST', expect: [201], body: {
        assetId: job.assetId, title: job.assetId ? '' : job.meta.title, mimeType: job.mimeType, size: job.bytes.length,
        source: job.meta.source, license: job.meta.license, alt: job.meta.alt, transcript: job.meta.transcript,
      } });
      const sent = await fetch(reservation.uploadUrl, {
        method: 'POST', body: job.bytes, signal: AbortSignal.timeout(120_000),
        headers: { Authorization: `Bearer ${token}`, apikey: publishable, 'Content-Type': job.mimeType, 'x-upsert': 'false' },
      });
      if (!sent.ok) throw new Error(`Envoi de ${job.media.key} refusé par le stockage (HTTP ${sent.status}).`);
      const done = await call(`/media/uploads/${reservation.id}/finalize`, { method: 'POST', body: {} });
      if (done.status !== 'available') throw new Error(`Fichier ${job.media.key} refusé : ${done.reason ?? done.status}`);
      if (job.assetId) await call(`/media/${done.assetId}`, { method: 'PUT', body: job.meta });
      assets.set(job.media.key, { assetId: done.assetId, version: done.version });
      state.media[job.media.key] = { assetId: done.assetId, version: done.version, sha256: job.digest };
      uploaded++;
      if (uploaded % 20 === 0) {
        save();
        log(`  ${uploaded}/${pending.length} fichiers déposés…`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
  save();
  log(`${label} · médias : ${uploaded} déposé(s), ${reused} déjà à jour.`);
  return assets;
}

/**
 * Niveau du catalogue aligné sur le bloc « catalogue » de level.json (format 5) : créé s'il manque (POST /levels, compte
 * administrateur), puis titre, description, position et prérequis mis à jour s'ils diffèrent (PUT /catalogue/levels/{id},
 * droit d'éditeur). Sans bloc (A1, A2 au format 4), le niveau doit exister ; un prérequis qui n'est pas le niveau
 * disponible précédent est seulement signalé.
 */
export async function ensureLevel({ call, levelId, wanted, expectedPrerequisite, log = console.log }) {
  const code = levelId.toUpperCase();
  let current = (await call('/catalogue/levels')).find((item) => item.id === levelId);
  if (!current) {
    if (!wanted) throw new Error(`Niveau ${levelId} absent du catalogue.`);
    try {
      await call('/levels', { method: 'POST', expect: [201], body: { code, title: wanted.title, description: wanted.description ?? '' } });
    } catch (error) {
      throw new Error(`Niveau ${code} absent du catalogue : seul un compte administrateur peut le créer (${error.message}). `
        + 'Créez-le dans Catalogue › niveaux ou relancez l’import avec un compte administrateur.');
    }
    log(`${code} · niveau créé dans le catalogue.`);
    current = (await call('/catalogue/levels')).find((item) => item.id === levelId);
    if (!current) throw new Error(`Niveau ${levelId} introuvable après sa création.`);
  }
  if (!wanted) {
    if (expectedPrerequisite && current.prerequisiteLevelId !== expectedPrerequisite) {
      log(`Attention : le niveau ${code} ne requiert pas encore le niveau ${expectedPrerequisite.toUpperCase()} (Catalogue › niveaux).`);
    }
    return current;
  }
  const target = {
    title: wanted.title ?? current.title, description: wanted.description ?? current.description ?? '',
    position: wanted.position ?? current.position ?? null,
    prerequisiteLevelId: wanted.prerequisiteLevelId === undefined ? current.prerequisiteLevelId ?? null : wanted.prerequisiteLevelId,
  };
  const changed = Object.keys(target).filter((key) => (target[key] ?? null) !== (current[key] ?? null));
  if (changed.length) {
    await call(`/catalogue/levels/${levelId}`, { method: 'PUT', body: target });
    log(`${code} · niveau du catalogue mis à jour (${changed.join(', ')}).`);
  }
  return { ...current, ...target };
}

/** Adresse d'une pile locale (recette) : seule destination admise pour la banque d'essai. */
const isLocalApi = (api) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(api).hostname);

/**
 * Niveaux de cours (content/de, genre course) ou, avec bank (entrainement, certification), niveaux d'une banque de
 * l'espace exercices (racine BANKS[bank].directory, ou base) : versions du genre seulement, niveau du catalogue jamais
 * modifié (il doit exister). Une version déjà publiée avec ce contenu reste telle quelle. La banque d'essai
 * (level.json « essai: true ») ne s'importe que sur une pile locale.
 */
export async function importContent({ api, token, publishable, levels, publish = false, statePath, log = console.log, bank = null,
  base = null }) {
  const target = bank ? bankOf(bank) : null;
  if (bank && !target) throw new Error(`Banque « ${bank} » inconnue (${Object.keys(BANKS).join(', ')}).`);
  const kind = target?.kind ?? 'course';
  const directory = base ?? target?.directory ?? contentDir;
  const { state, save } = importState(statePath);
  const call = apiClient(api, token);
  const results = [];
  const available = availableLevels(directory);
  const manifest = audioManifest(mediaDirectories(directory).audio);

  for (const levelId of levels ?? available) {
    const level = loadLevel(levelId, directory);
    const label = target ? `${levelId.toUpperCase()} · ${target.label}` : levelId.toUpperCase();
    if (level.partial) throw new Error(`${label} : construction partielle (--only), à reconstruire en entier avant l’import.`);
    if (levelKind(level) !== kind) throw new Error(`${label} : niveau de genre ${levelKind(level)} dans ${directory}, ${kind} attendu.`);
    if (level.essai && !isLocalApi(api)) throw new Error(`${label} : la banque d’essai ne s’importe que sur une pile locale (recette).`);
    if (target) await ensureLevel({ call, levelId, wanted: null, expectedPrerequisite: null, log });
    else {
      // Prérequis attendu d'un niveau sans bloc catalogue : le niveau disponible qui le précède (A2 → A1).
      const previous = available[available.indexOf(levelId) - 1] ?? null;
      await ensureLevel({ call, levelId, wanted: level.catalogue ?? null, expectedPrerequisite: level.catalogue ? null : previous, log });
    }
    const assets = await uploadMedia({ call, token, publishable, mediaList: allMedia(level), state, save, label, log, base: directory });

    const document = buildDocument(level, assets, { manifest });
    const silent = unresolvedVocabulary(level, document);
    if (silent) throw new Error(`${levelId.toUpperCase()} : ${silent} mot(s) du lexique sans segment audio (régénérez les sons avec synthesize-v3.py).`);
    const body = JSON.stringify(document);
    if (Buffer.byteLength(body) > MAX_BODY) throw new Error(`Document ${levelId} trop volumineux (${Buffer.byteLength(body)} octets).`);
    const digest = sha256(body);
    if (target) state.banks = { ...state.banks, [kind]: { ...state.banks?.[kind] } };
    const levelState = target ? state.banks[kind][levelId] : state.levels[levelId];
    const current = (await call('/catalogue/levels')).find((item) => item.id === levelId);
    if (!current) throw new Error(`Niveau ${levelId} absent du catalogue.`);
    // Versions du genre importé : un catalogue antérieur aux genres (P2) n'a que des cours et n'accepte pas de banque.
    if (target && current.versions.some((version) => version.kind === undefined)) {
      throw new Error(`${label} : le catalogue ne connaît pas encore les genres de version (déployez le catalogue de P2 avant d’importer une banque).`);
    }
    const versions = current.versions.filter((version) => (version.kind ?? 'course') === kind);
    const published = versions.find((version) => version.status === 'published');
    if (levelState?.digest === digest && published?.id === levelState.versionId) {
      log(`${label} · version ${published.number} déjà publiée avec ce contenu.`);
      results.push({ levelId, ...(target ? { kind } : {}), versionId: published.id, number: published.number, published: true, unchanged: true });
      continue;
    }
    const draft = versions.find((version) => version.status === 'draft')
      ?? await call(`/catalogue/levels/${levelId}/versions`, { method: 'POST', body: target ? { kind } : {}, expect: [201] });
    const saved = await call(`/catalogue/versions/${draft.id}`, { method: 'PUT', body: document });
    if (!saved.checks.publishable) {
      for (const issue of saved.checks.issues.slice(0, 20)) log(`  · ${issue.path} : ${issue.message}`);
      throw new Error(`${label} : brouillon ${saved.version.number} enregistré mais incomplet.`);
    }
    log(`${label} · brouillon ${saved.version.number} enregistré et complet (${(body.length / 1024).toFixed(0)} Ko).`);
    let result = { levelId, ...(target ? { kind } : {}), versionId: draft.id, number: saved.version.number, published: false };
    if (publish) {
      const done = await call(`/catalogue/versions/${draft.id}/publish`, { method: 'POST', body: {} });
      log(`${label} · version ${done.version.number} publiée (${done.media.length} médias publiés avec elle).`);
      if (target) state.banks[kind][levelId] = { versionId: draft.id, digest };
      else state.levels[levelId] = { versionId: draft.id, digest };
      result = { ...result, published: true };
    }
    save();
    results.push(result);
  }
  return results;
}

/**
 * Test de niveau : sons déposés, brouillon de la langue repris ou créé, banque enregistrée et contrôlée, publiée si
 * demandé (la banque publiée précédente est alors retirée). Une banque déjà publiée avec ce contenu reste telle quelle.
 */
export async function importPlacement({ api, token, publishable, publish = false, statePath, log = console.log }) {
  const placement = loadPlacement();
  if (!placement) throw new Error('Test de niveau introuvable : content/de/placement/placement.json');
  const { state, save } = importState(statePath);
  const call = apiClient(api, token);
  const label = `Test de niveau (${placement.languageId})`;
  const assets = await uploadMedia({ call, token, publishable, mediaList: placementMedia(placement), state, save, label, log });
  const document = buildPlacementDocument(placement, assets);
  const body = JSON.stringify(document);
  if (Buffer.byteLength(body) > MAX_BODY) throw new Error(`Test de niveau trop volumineux (${Buffer.byteLength(body)} octets).`);
  const digest = sha256(body);
  const tests = (await call('/catalogue/placement-tests')).filter((test) => test.languageId === placement.languageId);
  const published = tests.find((test) => test.status === 'published');
  const known = state.placement[placement.languageId];
  if (known?.digest === digest && published?.id === known.testId) {
    log(`${label} · banque ${published.number} déjà publiée avec ce contenu.`);
    return { testId: published.id, number: published.number, published: true, unchanged: true };
  }
  const draft = tests.find((test) => test.status === 'draft')
    ?? await call('/catalogue/placement-tests', { method: 'POST', body: { languageId: placement.languageId }, expect: [201] });
  const saved = await call(`/catalogue/placement-tests/${draft.id}`, { method: 'PUT', body: document });
  if (!saved.checks.publishable) {
    for (const issue of saved.checks.issues.slice(0, 20)) log(`  · ${issue.path} : ${issue.message}`);
    throw new Error(`${label} : brouillon ${saved.test.number} enregistré mais incomplet.`);
  }
  const count = document.tiers.reduce((total, tier) => total + tier.questions.length, 0);
  log(`${label} · brouillon ${saved.test.number} enregistré et complet (${document.tiers.length} paliers, ${count} questions).`);
  if (!publish) return { testId: draft.id, number: saved.test.number, published: false };
  const done = await call(`/catalogue/placement-tests/${draft.id}/publish`, { method: 'POST', body: {} });
  log(`${label} · banque ${done.test.number} publiée (${done.media.length} médias publiés avec elle).`);
  state.placement[placement.languageId] = { testId: draft.id, digest };
  save();
  return { testId: draft.id, number: done.test.number, published: true };
}

// --- Banques de quiz LinguaKlar (EVO-156) -------------------------------------------------------------------------------

const OUTCOMES = {
  unchanged: 'identique à la version publiée',
  draft_unchanged: 'identique au brouillon',
  draft_saved: 'brouillon enregistré',
  published: 'publiée',
  would_save: 'serait enregistrée en brouillon',
  would_publish: 'serait publiée',
};

/** Contrôle local d'une banque construite : structure, complétude, taille (sans appel à l'API). */
export function checkQuizDocument(document) {
  const errors = structureErrors(document);
  const size = Buffer.byteLength(JSON.stringify(document));
  if (size > MAX_BODY) errors.push(`Document trop volumineux (${size} octets, 2 Mo au plus).`);
  return { errors, check: checkBank(document), size };
}

/**
 * Banques de quiz LinguaKlar : document de content/de-quiz/<niveau>.json envoyé à POST /catalogue/quiz-banks/import (le
 * catalogue le contrôle, compare son empreinte et ne change rien s'il le connaît déjà). Avec contentKey, la clé de
 * contenu remplace la session (en-tête « Authorization: ContentKey … »). Un niveau refusé n'arrête pas les autres ; la
 * fonction lève une erreur à la fin si l'un d'eux a échoué.
 */
export async function importQuizBanks({ api, token, contentKey, levels, publish = false, serverDryRun = false,
  replaceDraft = false, log = console.log }) {
  const call = contentKey ? apiClient(api, contentKey, 'ContentKey') : apiClient(api, token);
  const failures = [];
  for (const levelId of levels) {
    const label = `Quiz LinguaKlar ${levelId.toUpperCase()}`;
    const document = loadQuizBank(levelId);
    const { errors, check } = checkQuizDocument(document);
    if (errors.length) {
      for (const error of errors.slice(0, 20)) log(`  · ${error}`);
      failures.push(`${label} : document mal formé (node infra/content/build-quiz.mjs --level ${levelId}).`);
      continue;
    }
    if (publish && !check.publishable) {
      for (const issue of check.issues.slice(0, 20)) log(`  · ${issue.message}`);
      failures.push(`${label} : banque incomplète, non publiée.`);
      continue;
    }
    try {
      const result = await call('/catalogue/quiz-banks/import', {
        method: 'POST', body: { bank: document, dryRun: serverDryRun, publish, replaceDraft }, expect: [200],
      });
      const changes = result.changes
        ? ` · par rapport à la version ${result.changes.against} : +${result.changes.added} ~${result.changes.changed} −${result.changes.removed}`
        : '';
      log(`${label} · ${OUTCOMES[result.outcome] ?? result.outcome}${result.bank ? ` (version ${result.bank.number})` : ''}`
        + ` · ${document.questions.length} questions${changes}${result.checks.warnings.length ? ` · ${result.checks.warnings.length} conseil(s)` : ''}`);
    } catch (error) {
      const hint = /HTTP 409/.test(error.message) && /éditeur/.test(error.message) ? ' (--replace-draft pour le remplacer)' : '';
      failures.push(`${label} : ${error.message}${hint}`);
    }
  }
  for (const failure of failures) log(failure);
  if (failures.length) throw new Error(`${failures.length} banque(s) de quiz non importée(s).`);
}

/** Import à blanc des banques de quiz : documents présents, contrôle et taille (sans appel à l'API). */
function dryRunQuizBanks(levels) {
  if (!levels.length) {
    console.log('Quiz LinguaKlar · aucune banque construite (node infra/content/build-quiz.mjs).');
    return false;
  }
  let ready = true;
  for (const levelId of levels) {
    const { errors, check, size } = checkQuizDocument(loadQuizBank(levelId));
    const { counts } = check;
    console.log(`Quiz LinguaKlar ${levelId.toUpperCase()} · ${counts.total} questions (${counts.kinds.true_false} vrai-faux) · `
      + `document ${(size / 1024).toFixed(0)} Ko · ${errors.length ? 'MAL FORMÉ' : check.publishable ? 'publiable' : 'incomplet'}`
      + (check.warnings.length ? ` · ${check.warnings.length} conseil(s)` : ''));
    for (const line of [...errors, ...check.issues.map((issue) => issue.message)].slice(0, 10)) console.error(`  · ${line}`);
    if (errors.length || !check.publishable) ready = false;
  }
  return ready;
}

// --- Ciné-club (EVO-055) -------------------------------------------------------------------------------------------------

/** Documents de film construits (content/<langue>/cine/<filmId>.json, build-cine.mjs), filtrés par identifiant. */
export function loadFilms(ids = null) {
  const base = join(root, 'content');
  const files = existsSync(base) ? readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[a-z]{2}$/.test(entry.name) && existsSync(join(base, entry.name, 'cine')))
    .flatMap((entry) => readdirSync(join(base, entry.name, 'cine')).filter((name) => name.endsWith('.json')).sort()
      .map((name) => join(base, entry.name, 'cine', name))) : [];
  const films = files.map((file) => ({ file, document: JSON.parse(readFileSync(file, 'utf8')) }))
    .filter(({ document }) => !ids || ids.includes(document.film?.id));
  const missing = (ids ?? []).filter((id) => !films.some(({ document }) => document.film?.id === id));
  if (missing.length) throw new Error(`Film(s) introuvable(s) dans content/<langue>/cine : ${missing.join(', ')} (node infra/content/build-cine.mjs).`);
  return films;
}

/**
 * Forme comparable d'un document de film : sans les champs en lecture seule de l'éditeur (levelCode, statut, dates,
 * lessonId, checks), sans valeurs nulles ni « approx: false » (valeur par défaut), clés triées. Sert à reconnaître un
 * film déjà à jour et un film modifié dans l'éditeur depuis le dernier import.
 */
export function comparableFilm(document) {
  const READ_ONLY = new Set(['levelCode', 'status', 'publishedAt', 'updatedAt', 'lessonId', 'checks', 'format', 'questionCount']);
  const clean = (value) => {
    if (Array.isArray(value)) return value.map(clean);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort()
      .filter((key) => !READ_ONLY.has(key) && value[key] !== null && value[key] !== undefined && !(key === 'approx' && value[key] === false))
      .map((key) => [key, clean(value[key])]));
  };
  // Une question sans type est un choix (document de version) : « type: null » et « choice » se valent.
  const sequences = (document.sequences ?? []).map((sequence) => ({ ...sequence,
    questions: (sequence.questions ?? []).map((question) => ({ ...question, type: question.type ?? 'choice' })) }));
  return JSON.stringify(clean({ film: document.film, sequences }));
}

/**
 * Films du Ciné-club : document enregistré par PUT /catalogue/films/{id} (création ou remplacement, statut conservé),
 * contrôlé, puis publié si --publish. Idempotent : un film identique à la source, ou resté tel que le dernier import l'a
 * laissé (état local : empreinte de la source et du document renvoyé par le catalogue), n'est pas réécrit. Un film
 * modifié dans l'éditeur depuis (bornes ajustées en regardant, par exemple) n'est pas écrasé sans --force : reporter
 * d'abord les changements dans la source content/cine/<langue>/<filmId>.mjs.
 */
export async function importFilms({ api, token, ids = null, publish = false, force = false, statePath, log = console.log }) {
  const { state, save } = importState(statePath);
  state.films ??= {};
  const call = apiClient(api, token);
  const results = [];
  const summaries = await call('/catalogue/films');
  for (const { document } of loadFilms(ids)) {
    const { id } = document.film;
    const body = JSON.stringify(document);
    if (Buffer.byteLength(body) > MAX_BODY) throw new Error(`Film ${id} trop volumineux (${Buffer.byteLength(body)} octets).`);
    const local = sha256(comparableFilm(document));
    const summary = summaries.find((item) => item.id === id) ?? null;
    let status = summary?.status ?? null;
    const known = state.films[id] ?? null;
    let remote = null;
    let upToDate = false;
    if (summary) {
      remote = sha256(comparableFilm(await call(`/catalogue/films/${encodeURIComponent(id)}`)));
      // À jour : le catalogue porte la source, ou rien n'a changé depuis le dernier import de cette même source.
      upToDate = remote === local || (known?.digest === local && known?.remote === remote);
      const edited = remote !== local && remote !== known?.remote;
      if (edited && !force) {
        throw new Error(`Film ${id} : le catalogue diffère de ${known ? 'votre dernier import' : 'la source'} (modifié dans l’éditeur ?). `
          + 'Reportez les changements dans content/cine (bornes notamment), reconstruisez, ou relancez avec --force pour les écraser.');
      }
    }
    if (upToDate) {
      log(`Film ${id} · déjà à jour au catalogue (${status === 'published' ? 'publié' : 'brouillon'}).`);
    } else {
      const saved = await call(`/catalogue/films/${encodeURIComponent(id)}`, { method: 'PUT', body: document });
      remote = sha256(comparableFilm(saved));
      status = saved.film?.status ?? status ?? 'draft';
      const issues = saved.checks?.issues ?? [];
      log(`Film ${id} · ${summary ? 'mis à jour' : 'créé'} (${document.sequences.length} séquences, ${(body.length / 1024).toFixed(0)} Ko, `
        + `${status === 'published' ? 'publié' : 'brouillon'})${saved.checks?.publishable === false ? ' · incomplet' : ''}.`);
      for (const issue of issues.slice(0, 20)) log(`  · ${issue.path} : ${issue.message}`);
      if (publish && saved.checks?.publishable === false) throw new Error(`Film ${id} : enregistré mais incomplet, publication impossible.`);
    }
    state.films[id] = { digest: local, remote };
    save();
    if (publish && status !== 'published') {
      const done = await call(`/catalogue/films/${encodeURIComponent(id)}/publish`, { method: 'POST', body: {} });
      status = done.status ?? 'published';
      log(`Film ${id} · publié.`);
    }
    results.push({ filmId: id, status });
  }
  return results;
}

/** Import à blanc des films : documents présents, taille, séquences, questions, bornes approchées (sans appel à l'API). */
function dryRunFilms(ids) {
  let ready = true;
  const films = loadFilms(ids);
  if (!films.length) console.log('Ciné-club · aucun film construit (node infra/content/build-cine.mjs).');
  for (const { document } of films) {
    const size = Buffer.byteLength(JSON.stringify(document));
    const questions = document.sequences.reduce((total, sequence) => total + (sequence.questions?.length ?? 0), 0);
    const approx = document.sequences.filter((sequence) => sequence.approx).length;
    console.log(`Film ${document.film.id} (${String(document.film.levelId).toUpperCase()}) · ${document.sequences.length} séquences · `
      + `${questions} questions · document ${(size / 1024).toFixed(0)} Ko`
      + (approx ? ` · ${approx} à bornes approchées` : '')
      + (size > MAX_BODY ? ' — TROP VOLUMINEUX' : size > WARN_BODY ? ' — proche de la limite de 2 Mo' : ''));
    if (size > MAX_BODY || !document.sequences.length) ready = false;
  }
  return ready;
}

async function password() {
  if (process.env.LINGUACAP_PASSWORD) return process.env.LINGUACAP_PASSWORD;
  const input = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  input._writeToOutput = (text) => { if (text.includes('Mot de passe')) process.stdout.write(text); };
  const value = await new Promise((resolve) => input.question('Mot de passe : ', resolve));
  input.close();
  process.stdout.write('\n');
  return value;
}

/** Entrées de vocabulaire dont le son n'a pas pu être résolu (segment absent du manifeste audio). */
function unresolvedVocabulary(level, document) {
  const expected = level.modules.flatMap((module) => (module.vocabulary ?? []).filter((entry) => entry.audio)).length;
  const resolved = (document.modules ?? []).flatMap((module) => module.vocabulary ?? []).filter((entry) => entry.audio).length;
  return expected - resolved;
}

/** Fichiers présents et taille du document envoyé, sans appel à l'API (médias fictifs). */
function dryRun(label, mediaList, build, check = () => 0, base = contentDir) {
  const assets = new Map();
  let bytes = 0;
  const missing = [];
  for (const media of mediaList) {
    const { file } = mediaFile(media, base);
    if (!existsSync(file)) missing.push(`${media.key} : ${file}`);
    else bytes += readFileSync(file).length;
    assets.set(media.key, { assetId: `a-${media.key}`.slice(0, 60), version: 1 });
  }
  const document = build(assets);
  const size = Buffer.byteLength(JSON.stringify(document));
  const silent = check(document);
  console.log(`${label} · ${assets.size} médias (${(bytes / 1048576).toFixed(1)} Mo) · document ${(size / 1024).toFixed(0)} Ko`
    + (size > MAX_BODY ? ' — TROP VOLUMINEUX' : size > WARN_BODY ? ' — proche de la limite de 2 Mo' : '')
    + (silent ? ` · ${silent} mot(s) du lexique sans segment audio` : ''));
  for (const line of missing.slice(0, 10)) console.error(`  Fichier manquant · ${line}`);
  if (missing.length > 10) console.error(`  … et ${missing.length - 10} autre(s).`);
  return missing.length === 0 && size <= MAX_BODY && !silent;
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };
  // --bank entrainement|certification|examens|blancs : banques de l'espace exercices, examens de passage et examens blancs (racine
  // BANKS[…].directory ou --content <racine>).
  const bank = option('bank') ? bankOf(option('bank')) : null;
  if (option('bank') && !bank) throw new Error(`--bank « ${option('bank')} » : ${Object.keys(BANKS).join(' ou ')}.`);
  const bankRoot = bank ? (option('content') ? resolve(option('content')) : bank.directory) : null;
  const levels = option('level') ? [option('level')] : availableLevels(bankRoot ?? undefined);
  const placementOnly = args.includes('--placement');
  const filmsOnly = args.includes('--films');
  const quizOnly = args.includes('--quiz');
  const quizLevels = option('level') ? [option('level').toLowerCase()] : builtQuizLevels();
  const filmIds = args.flatMap((value, index) => (args[index - 1] === '--film' ? value.split(',') : [])).filter(Boolean);
  if (args.includes('--dry-run') && bank) {
    if (!levels.length) {
      console.error(`${bank.name} · aucun niveau construit dans ${bankRoot} (node infra/content/build-exercices.mjs).`);
      process.exitCode = 1;
      return;
    }
    const manifest = audioManifest(mediaDirectories(bankRoot).audio);
    for (const levelId of levels) {
      const level = loadLevel(levelId, bankRoot);
      const label = `${levelId.toUpperCase()} · ${bank.label}${level.essai ? ' (essai)' : ''}${level.variants ? ` · ${level.variants.length} ${bank.kind === 'mock' ? 'sujet(s)' : 'variante(s)'}` : ''}`;
      if (level.partial || levelKind(level) !== bank.kind) {
        console.error(`${label} · ${level.partial ? 'construction partielle (--only) : à reconstruire en entier avant l’import' : `genre ${levelKind(level)}, ${bank.kind} attendu`}.`);
        process.exitCode = 1;
        continue;
      }
      if (!dryRun(label, allMedia(level), (assets) => buildDocument(level, assets, { manifest }), () => 0, bankRoot)) process.exitCode = 1;
    }
    return;
  }
  if (args.includes('--dry-run') && quizOnly) {
    if (!dryRunQuizBanks(quizLevels)) process.exitCode = 1;
    return;
  }
  if (args.includes('--dry-run')) {
    if (filmsOnly) {
      if (!dryRunFilms(filmIds.length ? filmIds : null)) process.exitCode = 1;
      return;
    }
    if (placementOnly) {
      const placement = loadPlacement();
      if (!placement) throw new Error('Test de niveau introuvable : content/de/placement/placement.json');
      if (!dryRun('Test de niveau', placementMedia(placement), (assets) => buildPlacementDocument(placement, assets))) process.exitCode = 1;
      return;
    }
    for (const levelId of levels) {
      const level = loadLevel(levelId);
      if (level.partial) {
        console.error(`${levelId.toUpperCase()} · construction partielle (build-b --only) : à reconstruire en entier avant l’import.`);
        process.exitCode = 1;
        continue;
      }
      const ready = dryRun(levelId.toUpperCase(), allMedia(level), (assets) => buildDocument(level, assets, { manifest: audioManifest() }),
        (document) => unresolvedVocabulary(level, document));
      if (!ready) process.exitCode = 1;
    }
    return;
  }
  const api = (option('api') ?? 'http://127.0.0.1:8080/api/v1').replace(/\/$/, '');
  const quizOptions = {
    api, levels: quizLevels, publish: args.includes('--publish'), serverDryRun: args.includes('--server-dry-run'),
    replaceDraft: args.includes('--replace-draft'),
  };
  if (quizOnly && args.includes('--content-key')) {
    // Clé de contenu : lue dans l'environnement seulement, jamais affichée.
    const contentKey = (process.env.LINGUACAP_CONTENT_KEY ?? '').trim();
    if (!contentKey) throw new Error('--content-key : définissez la variable LINGUACAP_CONTENT_KEY (voir content/quiz/README.md).');
    await importQuizBanks({ ...quizOptions, contentKey });
    return;
  }
  const supabase = option('supabase');
  const publishable = option('publishable-key') ?? process.env.LINGUACAP_PUBLISHABLE_KEY;
  if (!publishable && !((filmsOnly || quizOnly) && process.env.LINGUACAP_TOKEN)) {
    throw new Error('Indiquez la clé publique Supabase (--publishable-key).');
  }
  let token = process.env.LINGUACAP_TOKEN;
  if (!token) {
    const email = option('email');
    if (!supabase || !email) throw new Error('Indiquez --supabase et --email (ou LINGUACAP_TOKEN).');
    const response = await fetch(`${supabase.replace(/\/$/, '')}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: publishable, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: await password() }),
    });
    const session = await response.json();
    if (!response.ok || !session.access_token) throw new Error('Connexion refusée : vérifiez l’adresse et le mot de passe.');
    token = session.access_token;
  }
  const statePath = join(root, 'infra', 'content', '.import-state', `${new URL(api).host.replace(/[^a-z0-9.-]/gi, '_')}.json`);
  const publish = args.includes('--publish');
  if (quizOnly) {
    await importQuizBanks({ ...quizOptions, token });
    return;
  }
  if (filmsOnly) {
    await importFilms({ api, token, ids: filmIds.length ? filmIds : null, publish, force: args.includes('--force'), statePath });
    return;
  }
  if (placementOnly) {
    await importPlacement({ api, token, publishable, publish, statePath });
    return;
  }
  if (bank) {
    await importContent({ api, token, publishable, levels, publish, statePath, bank: bank.name, base: bankRoot });
    return;
  }
  await importContent({ api, token, publishable, levels, publish, statePath });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
