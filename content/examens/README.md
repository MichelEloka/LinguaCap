# Examens de passage : guide de rédaction (EVO-017)

L’examen de passage clôt un niveau du parcours : quatre épreuves chronométrées (Lesen, Hören, Schreiben, Sprechen), un seuil de 60 % **dans chaque épreuve**, aucune aide ni corrigé servi à l’élève. Chaque niveau compte **trois variantes** (formes parallèles, « Sujet A, B, C ») tirées au sort ; une variante déjà passée n’est plus proposée. Les variantes sont rédigées pour l’examen et **jamais servies ailleurs** (décision Q12) : les modèles P2 de l’espace exercices restent à l’entraînement.

```
content/examens/README.md                         ce guide
content/examens/lib.mjs                           aides : réexport de content/exercices/lib.mjs, cles(), epreuve(), MENTION_EXAMEN,
                                                  fermee() et production() (structure imposée)
content/examens/source/<niveau>/_level.mjs        structure imposée, thèmes réservés, sujets déjà pris (lot C1 : ne pas modifier)
content/examens/source/<niveau>/variante-<n>.mjs  une variante (lots R9 A1, R10 A2, R11 B1, R12 B2)
content/examens/source/_essai/a1/                 examens d’essai de la recette (une partie par épreuve)
content/de-examens/<niveau>/level.json            sortie (genre exam) : structure, médias de toutes les variantes, liste des variantes
content/de-examens/<niveau>/variante-<n>.json     sortie : une variante au format des évaluations, corrigé compris
content/de-examens/media/                         sons, images, manifestes et credits.json
```

Plan de référence : `plan-vague3.md` §8 (§8.3 genre exam, §8.6 modèle, §8.9 contenus). Les règles de qualité sont celles des cours (`content/b/README.md`, « Qualité attendue ») et des modèles P2 (`content/exercices/README.md`).

## Règles de contenu (impératives)

- **Original.** Formats des épreuves imités, jamais copiés ; aucun Modellsatz ni sujet officiel lu ou repris (Goethe, telc, ÖSD, TestDaF) ; rien de `resource-langue/` ; aucune marque, personne réelle, reprise de manuel ni contenu de la Deutsche Welle.
- **Aucune fuite.** Aucun texte, aucune question, aucun son repris d’un cours (`content/de`), d’une banque d’entraînement (`content/de-entrainement`), d’un modèle P2 (`content/de-certification`) ou d’une autre variante : `check-content` refuse toute suite de **8 mots** commune (formules usuelles exceptées). Les thèmes, situations et prénoms listés dans `dejaPris` de `_level.mjs` sont ceux des modèles P2 : n’en reprenez aucun. Chaque variante tire ses situations de **sa** liste `variantes[n].themes`.
- **Formes parallèles.** Même structure dans les trois variantes (imposée par `_level.mjs`, vérifiée par la construction et par le catalogue) ; difficulté comparable : longueur du document d’une même partie à **±20 %** entre variantes, durée des sons d’une même partie à **±25 %** (après synthèse), bonne réponse à des places variées.
- **Consignes du niveau.** A1 et A2 : français sans marqueur ; B1 : `bi()` (« allemand [fr] français ») ; B2 : `aide()` (« allemand [fr?] français »). Les consignes imposées des parties sont dans `_level.mjs` : n’en écrivez pas d’autre en tête du document.
- **Écoutes.** Deux écoutes par partie (contrôlées par l’interface) : n’écrivez pas « Sie hören den Text einmal ». Les transcriptions ne sont jamais servies.
- **Voix.** Kerstin, Thorsten et leurs variantes de hauteur (`sprecherin`, `sprecher`, `frau`, `mann`, `frau2`, `frau3`, `mann2`, `mann3`), jamais une voix MLS.

## Construire et contrôler

```bash
node infra/content/build-exercices.mjs --kind examen --level b1 --only variante-1 --out target/x-preview-r11   # aperçu d’une variante
node infra/content/check-content.mjs --strict --content target/x-preview-r11/de-examens                       # contrôle de l’aperçu
node infra/content/build-exercices.mjs --kind examen --level b1 --out target/x-preview-r11                    # trois variantes (parité)
node infra/content/build-exercices.mjs --kind examen                                                          # tous les niveaux → content/de-examens
node infra/content/check-content.mjs --strict --content content/de-examens
node infra/content/build-exercices.mjs --kind examen --essai && node infra/content/check-content.mjs --strict --content content/examens/essai/de-examens
```

- Rédigez et contrôlez **une variante à la fois** (aperçu `--only variante-<n> --out …`), puis les trois ensemble pour la parité.
- `--only` exige `--out` et écrit un `level.json` marqué `partial: true` (épreuves manquantes en avertissement, import refusé).
- Une erreur (clé inconnue, nombre de questions, format d’une question, son manquant, transcription montrée, clé de média hors préfixe…) arrête la construction sans rien écrire. Les avertissements (longueur du document, explication absente, image prévue absente, consigne longue) se corrigent avant la relecture.
- Un lot de rédaction ne lance **ni synthèse ni rendu** (lot G2) : le contrôle signale donc « manifeste audio absent » et « images pas encore rendues », c’est attendu.
- Rapport : items à faire relire par un germanophone (100 % des variantes sont relues avant publication), durées à vérifier en conditions réelles.

## Structure imposée (`_level.mjs`, lot C1)

| Niveau | Parties (L/H/S/Sp) | Questions | Productions | Minutes (L/H/S/Sp) | Points (L/H/S/Sp) |
|---|---|---|---|---|---|
| A1 | 3/3/2/3 | 30 | 5 | 25/20/20/15 = 80 | 15/15/15/15 |
| A2 | 4/4/2/3 | 40 | 5 | 30/30/30/15 = 105 | 20/20/20/20 |
| B1 | 5/4/3/3 | 60 | 6 | 65/40/60/15 = 180 | 30/30/100/100 |
| B2 | 5/4/2/2 | 60 | 4 | 65/40/75/15 = 195 | 30/30/100/100 |

Chaque partie de `_level.mjs` donne : titre par défaut, tâche (`task`, pour vous), consigne servie (`consigne`), minutes, points, et
- **partie fermée** (`fermee()`) : nombre de questions (`items`, un point chacune) et **formats** appliqués dans l’ordre et répétés : `rf` (Richtig / Falsch), `rfn` (avec « Steht nicht im Text » ou « Wird nicht gesagt »), `c3` (trois choix), `c4` (quatre choix), `c3|c4` (l’un ou l’autre) ; `['rf', 'c3']` = question 1 vrai ou faux, question 2 à trois choix, question 3 vrai ou faux… ; longueur conseillée du document (`words`) ou des sons (`seconds`, durée totale de la partie) ; nombre de sons et d’images (`supports`) ;
- **production** (`production()`) : grille (celle du niveau, `GRILLES.<niveau>.ecrit` ou `.oral`, ou une grille propre quand la partie a peu de points), bornes (`written: { minWords, maxChars }` ou `oral: { maxSeconds }`) et supports.

Un besoin de changer la structure (format, nombre de sons, minutes) se demande au coordinateur : elle est la même pour les trois variantes et contrôlée par le profil d’examen (`infra/content/level-profiles.mjs`, `bank.exam`).

## Écrire une variante

```js
// content/examens/source/b1/variante-1.mjs
import { aide, bi, choice, cles, epreuve, GRILLES, adapte, lignes, niveau, pause, son, support } from '../../lib.mjs';

const { richtigFalsch } = niveau('b1');
const k = cles('b1', 1);   // k('hoeren', 1, 'text1') → « b1-e1-hoeren-1-text1 »

export default {
  variante: 1,                                  // = numéro du fichier
  title: 'Arbeit und Ausbildung',               // 120 caractères au plus (défaut : titre de variantes[1] de _level.mjs)
  sections: [
    epreuve('lesen', { parts: [
      { teil: 1, title: 'Ein Blogbeitrag: Mein erstes Praktikum',   // « Teil 1 · » ajouté
        lesson: { description: lignes('MEIN ERSTES PRAKTIKUM', '', 'Im März habe ich …') },   // le document seul
        questions: [richtigFalsch('q1', 'Die Autorin …', 'falsch', bi('…', '…')), /* … 6 questions rf */],
      },
      /* Teil 2 à 5 */
    ] }),
    epreuve('hoeren', { parts: [
      { teil: 1, title: 'Kurze Texte',
        lesson: { description: 'Sie hören fünf kurze Texte.' },
        questions: [richtigFalsch('q1', 'Text 1: …', 'richtig', '…'), choice('q2', bi('Text 1: …?', '…'), [['…', true], ['…'], ['…']], '…'), /* … */],
        placements: [support(k('hoeren', 1, 'text1'), { questionId: 'q1', caption: 'Text 1' }),
          support(k('hoeren', 1, 'text1'), { questionId: 'q2', caption: 'Text 1' }), /* … */] },
    ] }),
    epreuve('schreiben', { parts: [
      { teil: 1, title: 'Eine E-Mail an Jana',
        lesson: { description: lignes('SITUATION', bi('…', '…'), '', 'AUFGABE', bi('…', '…'), '• …', '• …', '• …') },
        mission: { written: { prompt: bi('Schreiben Sie …', 'Écrivez …') },                       // facultatif
          criteria: adapte(GRILLES.b1.ecrit, { aufgabe: bi('Aufgabe: …', 'Tâche : …') }) } },   // facultatif
    ] }),
    epreuve('sprechen', { parts: [
      { teil: 1, title: 'Ein Fest planen', lesson: { description: lignes('PLANUNG', '• …') },
        placements: [support(k('sprechen', 1, 'partner'))] },
    ] }),
  ],
  media: [
    son(k('hoeren', 1, 'text1'), 'Text 1 · Nachricht auf dem Anrufbeantworter', [['frau', '…', 'Name'], pause(0.6), ['frau', '…']]),
    son(k('sprechen', 1, 'partner'), 'Partner · Vorschläge', [['sprecherin', '…', 'Prüferin'], pause(1), ['mann2', '…', 'Tim']]),
  ],
};
```

- **N’écrivez pas** ce que `_level.mjs` impose : minutes, stratégies, libellé et seuil d’une épreuve ; `kind`, `estimatedMinutes`, `maxPoints` d’une partie (s’ils sont écrits, ils doivent être identiques) ; la consigne de tête ; les bornes d’une production.
- **Partie fermée** : `lesson.description` (le document : texte, annonces, affiche, situation), `questions` (seulement `choice()` et `richtigFalsch()`, une seule bonne réponse, identifiants `q1`, `q2`… uniques dans la partie, explication pour la relecture, jamais servie à l’élève), `placements` (sons et images). Un son d’écoute porté par plusieurs questions se place une fois par question (`questionId`).
- **Production** : `lesson.description` (situation, tâche, points ou cartes), `mission` facultative : `written.prompt` ou `oral.prompt` (ajouté après la description) et `criteria` = `adapte(grille, { id: libellé })` pour préciser les libellés (mêmes critères, mêmes points). Pas de `checklist` : aucune aide pendant l’examen.
- **Sons et images** : clés produites par `cles(niveau, numéro)` (préfixe `<niveau>-e<numéro>-` obligatoire) ; un média déclaré mais jamais placé est retiré avec un avertissement. Les gabarits d’images sont ceux de `render-images.mjs` (`document`, `form`, `cards`, `grid`, `single`, `scene`…), comme dans les modèles P2.
- **Textes libres** (rare) : `credits: ['libre/…']` sur la partie, fichier inscrit au registre `content/exercices/libre/registre.json` ; l’attribution est ajoutée à la consigne.

## Ce que fait la construction

- `id` de chaque partie : `<niveau>-e<numéro>-<épreuve>-<teil>` (ex. `b1-e2-hoeren-3`) ; clé de la variante `<niveau>-<numéro>` (`b1-2`), libellé « Sujet B ».
- Consigne servie (`instructions`) = consigne imposée + document + consigne de mission + bornes de la production (« Länge: mindestens 70 Wörter, höchstens 1000 Zeichen. », marquée selon le niveau) + attributions.
- Grille de 20 points ramenée aux points de la partie : critères entiers d’au moins un point, de somme `maxPoints` (Évaluations additionne les critères).
- Supports : transcription toujours masquée (`hidden`).
- Présentation de la variante : sa `description` éventuelle, puis celle de l’examen, avec la mention « Format de type Goethe-Zertifikat, telc, ÖSD. LinguaKarl n’est affilié à aucun organisme certificateur. » (2 000 caractères au plus).

## Documents produits (contrat avec le catalogue, lot X1)

`level.json` : `{ levelId, format: 6, kind: "exam", source, essai?, partial?, bank: { title, description }, settings, exam: { passPercent, minutes, writtenMinutes, plannedVariants, sections, parts }, assessments: [], media: [...], modules: [], variants: [{ number, key, label, title, file }] }` (`exam.parts` : structure imposée avec les consignes, pour les contrôles).

`variante-<n>.json` : `{ number, key, label, title, description, sources, audioProfile, layer, sections: [{ section, label, minutes, maxPoints, passPercent, strategies }], parts: [{ id, section, teil, maxPoints, competence, mode, title, estimatedMinutes, instructions, questions: [{ id, type: "choice", prompt, explanation, options: [{ id, label, correct }] }], criteria: [{ id, label, maxPoints }], placements: [{ media, usage, caption?, questionId?, transcriptVisibility: "hidden", decorative }], production?, credits? }] }`.

Import (`import-content.mjs --bank examens`) : brouillon de genre `exam` par niveau, `{ kind: "exam", settings, diagnostic: null, modules: [], assessments: [], variants: [{ number, title, description, sections, parts: [{ id, section, teil, maxPoints, competence, mode, title, instructions, questions, criteria, placements }] }] }`, supports résolus en `{ assetId, assetVersion, usage, alt, caption, transcriptVisibility, decorative, questionId, optionId }` (`ExamVariant` et `ExamPart` de `VersionDocument.java`). `estimatedMinutes`, `production`, `key`, `label` restent locaux. Publication refusée tant que le niveau n’a pas de cours publié ; trois variantes au moins.

## Sons, images, import (lot G2 et coordinateur)

```bash
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W):/repo" -v "$(pwd -W)/target/linguacap-piper-voices-v3:/voices:ro" -w /repo   linguacap-tts-v3 python -B infra/content/tts/synthesize-v3.py --content /repo/content/de-examens
PLAYWRIGHT_CHANNEL=msedge node infra/content/render-images.mjs --content content/de-examens   # essai : --bank essai-examens
node infra/content/check-content.mjs --strict --content content/de-examens
node infra/content/import-content.mjs --dry-run --bank examens [--level b1] [--content content/examens/essai/de-examens]
node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --bank examens [--publish]
```
