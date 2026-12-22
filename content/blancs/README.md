# Examens blancs : guide de rédaction (EVO-018, EVO-020)

L’examen blanc reproduit, chronomètre compris, le déroulement d’un certificat d’allemand : épreuves dans l’ordre du format, blocs communs (Lesen und Schreiben, Lesen und Sprachbausteine), oral en groupe, en binôme ou face à un examinateur simulés, préparation de l’oral. Le corrigé détaillé est servi **après la remise** ; aucun tirage imposé, aucune suite de parcours. Chaque sujet est un **sujet original LinguaKlar** au format d’un examen nommé exactement (« Format de type telc Deutsch B1 »), sans logo (décision Q6) ; LinguaKlar n’est affilié à aucun organisme certificateur.

```
content/blancs/README.md                         ce guide
content/blancs/formats.mjs                       formats confirmés (structure, sources, date), formats retirés, descripteurs (lot C2)
content/blancs/lib.mjs                           aides : réexport de content/examens/lib.mjs, cles(), fermee(), production(), partagee(), MENTION_BLANC()
content/blancs/source/<niveau>/_level.mjs        sujets prévus et leur format, structure imposée de chaque format, thèmes, déjà pris (lot C2 : ne pas modifier)
content/blancs/source/<niveau>/<famille>-<n>.mjs un sujet (lots R13 à R16) : famille goethe, telc ou osd ; n = numéro du sujet dans le niveau
content/blancs/source/_essai/a1/                 deux mini-sujets d’essai de la recette (telc-1, osd-2)
content/de-blancs/<niveau>/level.json            sortie (genre mock) : structures des formats, médias de tous les sujets, liste des sujets
content/de-blancs/<niveau>/subject-<n>.json      sortie : un sujet, son descripteur de format, corrigé compris
content/de-blancs/media/                         sons, images, manifestes et credits.json
```

Plan de référence : `plan-vague4.md` §2.2 (descripteur), §4 (formats), §5.4 (chaîne), §5.5 (règles), §17 (décisions Q5, Q6). Les règles de qualité sont celles des examens de passage (`content/examens/README.md`) et des modèles P2 (`content/exercices/README.md`).

## Règles de contenu (impératives)

- **Original.** Formats imités, jamais copiés. Aucun sujet officiel, Modellsatz, sujet d’exemple ni manuel lu ou repris (Goethe, telc, ÖSD, TestDaF) ; rien de `resource-langue/` (n’ouvrez pas ces fichiers) ; aucun contenu de la Deutsche Welle ; aucune marque, personne, ville ou étude réelle (villes inventées : vérifiez qu’elles n’existent pas).
- **Aucun organisme dans le sujet.** Ni logo ni nom d’organisme (Goethe-Institut, telc, ÖSD, TestDaF) dans les titres, documents, questions, choix, explications, scripts, titres et textes alternatifs des images : la mention et le libellé du format sont ajoutés par la construction (contrôlé).
- **Aucune fuite, dans les deux sens.** Aucune suite de **8 mots** commune avec un cours (`content/de`), une banque d’entraînement (`content/de-entrainement`), un modèle P2 (`content/de-certification`), un **sujet de passage** (`content/de-examens`, sujets scellés) ou un autre examen blanc ; réciproquement, le contrôle des sujets de passage compare aussi `content/de-blancs`. **Aucun thème ni texte d’un sujet de passage** (`content/examens`) : les titres et situations de `dejaPris` (`_level.mjs`) regroupent ceux des modèles P2 et des trois variantes de passage du niveau. Chaque sujet tire ses situations de **sa** liste `sujets[].themes`.
- **Consignes du niveau.** A1 et A2 : français sans marqueur ; B1 : `bi()` (« allemand [fr] français ») ; B2 : `aide()` (« allemand [fr?] français »). La consigne de tête de chaque partie est imposée par `_level.mjs` : n’en écrivez pas d’autre.
- **Qualité.** Allemand standard irréprochable, niveau CECRL du niveau ; une seule bonne réponse ; distracteurs plausibles, de longueur comparable (bonne réponse jamais plus de 1,35 fois plus longue), bonne réponse à des places variées ; explications utiles (jamais servies pendant l’examen, servies avec le corrigé).
- **ÖSD.** Au moins un enregistrement sur trois en allemand standard d’Autriche ou de Suisse **dans le lexique** (Jänner, Paradeiser, Matura, Velo, grüezi…) ; la synthèse n’imite aucun accent (voix disponibles), c’est une limite à signaler dans le rapport.
- **Voix.** Kerstin, Thorsten et leurs variantes de hauteur (`sprecherin`, `sprecher`, `frau`, `mann`, `frau2`, `frau3`, `mann2`, `mann3`), jamais une voix MLS ; pauses de 0,3 à 3 secondes.
- **Écoutes.** L’interface règle le nombre d’écoutes ; transcriptions jamais servies pendant l’examen.

## Formats confirmés (pages publiques consultées le 10 décembre 2026)

Seuls les éléments de structure ont été relevés (épreuves, parties, durées, oral, préparation), sur les pages HTML publiques des organismes, sans PDF, Modellsatz ni sujet d’exemple. Questions, points et règle de réussite ne figurent sur aucune page HTML : ce sont des **choix LinguaKlar** (« seuil retenu par LinguaKlar », 60 %). Détail (éléments confirmés et non confirmés) : `formats.mjs`.

| Format | Nom servi (« Format de type … ») | Épreuves dans l’ordre (minutes) | Oral | Règle LinguaKlar | Source |
|---|---|---|---|---|---|
| `telc-a1` | Start Deutsch 1 / telc Deutsch A1 | Hören 20 · Lesen und Schreiben 45 · Sprechen 15 | groupe, sans préparation | écrit 60 %, oral 60 % | telc.net/sprachpruefungen/zertifikatspruefung/deutsch/start-deutsch-1-/-telc-deutsch-a1/ (et la page anglaise) |
| `osd-a1` | ÖSD Zertifikat A1 (ZA1) | Lesen 25 · Hören 10 · Schreiben 20 · Sprechen 10 | individuel | écrit 60 %, oral 60 % | osd.at/portfolio-item/osd-zertifikat-a1-za1/ |
| `telc-a2` | Start Deutsch 2 / telc Deutsch A2 | Hören 20 · Lesen und Schreiben 50 · Sprechen 15 | binôme | écrit 60 %, oral 60 % | telc.net/sprachpruefungen/deutsch/start-deutsch-2-telc-deutsch-a2/ |
| `osd-a2` | ÖSD Zertifikat A2 (ZA2) | Lesen 30 · Hören 15 · Schreiben 30 · Sprechen 10 | individuel | écrit 60 %, oral 60 % | osd.at/portfolio-item/osd-zertifikat-a2-za2/ |
| `goethe-b1` | Zertifikat B1 (Goethe-Institut et ÖSD) | Lesen 65 · Hören 40 · Schreiben 60 · Sprechen 15 | binôme | 60 % dans chaque épreuve | osd.at/portfolio-item/osd-zertifikat-b1-zb1/ (examen commun ÖSD, Goethe-Institut, Université de Fribourg) |
| `telc-b1` | Zertifikat Deutsch / telc Deutsch B1 | Lesen und Sprachbausteine 90 · Hören 30 · Schreiben 30 · Sprechen 35 | binôme, 20 min de préparation | écrit 60 %, oral 60 % | telc.net/sprachpruefungen/deutsch/zertifikat-deutsch-telc-deutsch-b1/ |
| `telc-b2` | telc Deutsch B2 | Lesen und Sprachbausteine 90 · Hören 20 · Schreiben 30 · Sprechen 35 | binôme, 20 min de préparation | écrit 60 %, oral 60 % | telc.net/sprachpruefungen/zertifikatspruefung/deutsch/telc-deutsch-b2/ |
| `osd-b2` | ÖSD Zertifikat B2 (ZB2) | Lesen 90 · Hören 30 · Schreiben 90 · Sprechen 20 | individuel | écrit 60 %, oral 60 % | osd.at/portfolio-item/osd-zertifikat-b2-zb2/ |

Les minutes de Sprechen comprennent la préparation (35 = 20 de préparation + 15 d’épreuve). Le sujet A1 de format telc reprend la structure de l’examen Start Deutsch 1, développé avec le Goethe-Institut ; `prepares` ne cite que `telc` tant que la page du Goethe-Institut n’est pas confirmée.

**Formats retirés** (non rédigés, plan §4.2) : `goethe-a2` (Goethe-Zertifikat A2) et `goethe-b2` (Goethe-Zertifikat B2), goethe.de refusant l’accès automatique et aucune autre page officielle du Goethe-Institut ne décrivant l’examen ; TestDaF, reporté (décision Q5). Un format retiré revient si le responsable produit confirme sa structure en lisant la page HTML : ajouter alors le format à `formats.mjs` et son sujet à `_level.mjs`.

## Sujets prévus et volumes

| Niveau | Fichier | Format | Titre | Lot | Parties | Questions | Productions | Sons | Images | Documents à lire (mots) | Listes partagées |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A1 | `a1/telc-1.mjs` | telc-a1 | Einkaufen und Essen | R13 | 11 | 30 | 5 | 18 | 8 | 150 à 250 | aucune |
| A1 | `a1/osd-2.mjs` | osd-a1 | Freizeit und Wetter | R16 | 11 | 27 | 5 | 12 | 3 | 300 à 470 | Lesen 3 (6) |
| A2 | `a2/telc-1.mjs` | telc-a2 | Lernen und Weiterbildung | R13 | 11 | 30 | 5 | 14 | 3 | 340 à 510 | Lesen 3 (8) |
| A2 | `a2/osd-2.mjs` | osd-a2 | Natur, Wetter und Umwelt | R16 | 8 | 27 | 3 | 9 | 2 | 370 à 520 | Lesen 1 (7) |
| B1 | `b1/goethe-1.mjs` | goethe-b1 | Umwelt und Alltag | R14 | 15 | 60 | 6 | 13 | 0 | 1 280 à 1 680 | aucune |
| B1 | `b1/telc-2.mjs` | telc-b1 | Vereine, Ehrenamt und Freizeit | R15 | 12 | 60 | 4 | 14 | 0 | 1 330 à 1 790 | Lesen 1 (10), Lesen 3 (12), Sprachbausteine 2 (15) |
| B2 | `b2/telc-1.mjs` | telc-b2 | Mobilität und Stadtentwicklung | R15 | 12 | 60 | 4 | 14 | 0 | 1 690 à 2 230 | Lesen 1 (10), Lesen 3 (12), Sprachbausteine 2 (15) |
| B2 | `b2/osd-2.mjs` | osd-b2 | Kultur und Freizeit im Wandel | R16 | 11 | 45 | 5 | 5 | 1 | 1 840 à 2 340 | Lesen 1 (9), Lesen 3 (5) |

Sons et images : nombres imposés par les parties (`supports`) ; un son d’écoute porté par plusieurs questions compte une fois. Le détail de chaque partie (tâche, longueur, durée des sons, consigne) est dans `_level.mjs` (`task`, `words`, `seconds`).

## Construire et contrôler

```bash
node infra/content/build-exercices.mjs --kind blanc --level b1 --only telc-2 --out target/x-preview-r15   # aperçu d’un sujet
node infra/content/check-content.mjs --strict --content target/x-preview-r15/de-blancs                    # contrôle de l’aperçu
node infra/content/build-exercices.mjs --kind blanc                                                       # tous les niveaux → content/de-blancs
node infra/content/check-content.mjs --strict --content content/de-blancs
node infra/content/build-exercices.mjs --kind blanc --essai && node infra/content/check-content.mjs --strict --content content/blancs/essai/de-blancs
```

- Rédigez et contrôlez **un sujet à la fois** (`--only <famille>-<n>` exige `--out` ; `level.json` marqué `partial: true`, épreuves manquantes en avertissement, import refusé). Plusieurs sujets d’un même format dans un niveau sont comparés (parité ±20 % des documents, ±25 % des sons).
- Une erreur (clé inconnue, nombre de questions, format d’une question, liste partagée, son manquant, clé de média hors préfixe…) arrête la construction sans rien écrire. Les avertissements (longueur du document, explication absente, image prévue absente, consigne longue) se corrigent avant la relecture.
- Un lot de rédaction ne lance **ni synthèse ni rendu** (lot G3) : « manifeste audio absent » et « images pas encore rendues » sont attendus.

## Structure imposée (`_level.mjs`, lot C2)

`_level.mjs` déclare la banque du niveau, les **sujets prévus** (`{ numero, format, title, themes }`) et, pour chaque format, la structure de ses épreuves (`structures.<format>.epreuves.<épreuve> = { strategies, parts }`). Les épreuves sont les identifiants chronométrés du moteur (`lesen`, `hoeren`, `schreiben`, `sprechen`) dans l’ordre du format ; une épreuve peut regrouper plusieurs **compétences notées** : chaque partie porte alors `skill` (`schreiben` dans le bloc `lesen` de telc A1 et A2, `sprachbausteine` dans le bloc `lesen` de telc B1 et B2). Les parties sont numérotées 1, 2, 3… **dans chaque compétence** (Lesen Teil 1 à 3, puis Sprachbausteine Teil 1 et 2 dans la même épreuve).

Chaque partie donne titre par défaut, tâche (`task`, pour vous), consigne servie (`consigne`), minutes, points et
- **partie fermée** (`fermee()`) : `items` (un point chacun), formats appliqués dans l’ordre et répétés : `rf`, `rfn`, `c3`, `c4`, `c3|c4` et **`liste`** : une liste partagée de `liste` choix (4 à 15 : titres, annonces, personnes, mots) que chaque question reprend en entier ; `words`, `seconds`, `supports` ;
- **production** (`production()`) : grille (du niveau ou propre), bornes, supports.

La structure est contrôlée contre le profil de son format (`infra/content/level-profiles.mjs`, `MOCK_FORMATS`) : parties par compétence, questions, points, minutes de chaque épreuve (préparation de l’oral déduite de Sprechen). Un besoin de la changer se demande au coordinateur.

## Écrire un sujet

```js
// content/blancs/source/b1/telc-2.mjs
import { bi, choice, cles, epreuve, lignes, niveau, partagee, pause, son, support } from '../../lib.mjs';

const { richtigFalsch } = niveau('b1');
const k = cles('b1', 2);                 // k('sprachbausteine', 2, 'text') → « b1-m2-sprachbausteine-2-text »
const TITEL = partagee(['Neue Mitglieder gesucht', 'Ein Fest für alle', /* … 10 titres */]);
const WOERTER = partagee(['obwohl', 'deshalb', 'damit', /* … 15 mots */]);

export default {
  sujet: 2,                               // = numéro du nom de fichier
  format: 'telc-b1',                      // = format prévu dans _level.mjs
  title: 'Vereine, Ehrenamt und Freizeit',  // 120 caractères au plus (défaut : titre prévu)
  sections: [
    epreuve('lesen', { parts: [           // bloc Lesen und Sprachbausteine
      { teil: 1, title: 'Texte und Überschriften',
        lesson: { description: lignes('1', '…', '', '2', '…') },
        sharedOptions: TITEL.sharedOptions,
        questions: [TITEL.question('q1', bi('Text 1: Welche Überschrift passt?', 'Texte 1 : quel titre convient ?'), 'Ein Fest für alle', bi('…', '…')), /* … */] },
      /* Lesen Teil 2 et 3 */
      { skill: 'sprachbausteine', teil: 1, title: 'Ein Brief mit Lücken', lesson: { description: '… (1) … (2) …' },
        questions: [choice('q1', 'Lücke 1', [['mit'], ['bei', true], ['von']], bi('…', '…')), /* … 10 questions c3 */] },
      { skill: 'sprachbausteine', teil: 2, title: 'Ein Text mit Lücken', lesson: { description: '… (1) … (2) …' },
        sharedOptions: WOERTER.sharedOptions,
        questions: [WOERTER.question('q1', 'Lücke 1', 'deshalb', bi('…', '…')), /* … 10 questions */] },
    ] }),
    epreuve('hoeren', { parts: [
      { teil: 1, title: 'Nachrichten im Radio', lesson: { description: 'Sie hören fünf Nachrichten.' },
        questions: [richtigFalsch('q1', 'Nachricht 1: …', 'richtig', bi('…', '…')), /* … */],
        placements: [support(k('hoeren', 1, 'nachricht1'), { questionId: 'q1', caption: 'Nachricht 1' }), /* … */] },
    ] }),
    epreuve('schreiben', { parts: [{ teil: 1, title: 'Ein Brief an den Verein', lesson: { description: lignes('…', '• …') } }] }),
    epreuve('sprechen', { parts: [{ teil: 1, title: 'Kontakt aufnehmen', lesson: { description: '…' },
      placements: [support(k('sprechen', 1, 'partnerin'))] }, /* Teil 2 et 3 */] }),
  ],
  media: [
    son(k('hoeren', 1, 'nachricht1'), 'Nachricht 1 · Radio', [['sprecher', '…', 'Sprecher']]),
    son(k('sprechen', 1, 'partnerin'), 'Partnerin · Kontakt aufnehmen', [['frau', '…', 'Partnerin'], pause(2), ['frau', '…', 'Partnerin']]),
  ],
};
```

- **N’écrivez pas** ce que `_level.mjs` et le format imposent : minutes, stratégies, libellé et seuil d’une épreuve ; `kind`, `estimatedMinutes`, `maxPoints` d’une partie ; la consigne de tête ; les bornes d’une production ; la mention (ajoutée à la présentation).
- **Liste partagée** (`partagee(libellés)`, 4 à 15 choix d’identifiants a, b, c…) : `sharedOptions` sur la partie et `liste.question(id, énoncé, juste, explication)` pour chaque question (la bonne réponse se désigne par son libellé ou sa lettre). Le nombre de choix est celui de `_level.mjs` (`liste`). Un même choix juste plus de deux fois est signalé.
- **Partie fermée** : `lesson.description` (le document), `questions` (`choice()`, `richtigFalsch()`, questions de liste ; identifiants `q1`, `q2`… uniques dans la partie ; explication pour la correction), `placements`. Numérotez les questions **à partir de 1 dans chaque partie** (« Lücke 1 », « Text 1 »).
- **Production** : `lesson.description` (situation, points, cartes), `mission` facultative (`written.prompt` ou `oral.prompt`, `criteria` = `adapte(grille, { … })`). Pas de `checklist`.
- **Oral simulé** : partenaires (groupe, binôme) ou examinatrice enregistrés en sons de synthèse, avec des pauses pour les réponses de l’élève (3 secondes au plus par pause : l’élève enregistre ensuite sa réponse).
- **Médias** : clés produites par `cles(niveau, numéro)` (préfixe `<niveau>-m<numéro>-`) ; gabarits d’images de `render-images.mjs` (`document`, `form`, `cards`, `grid`, `single`, `scene`…), sans logo.

## Ce que fait la construction

- `id` de chaque partie : `<niveau>-m<numéro>-<compétence>-<teil>` (`b1-m2-sprachbausteine-2`) ; clé du sujet `<niveau>-m<numéro>` (`b1-m2`), libellé « Sujet 2 » ; fichier `subject-<numéro>.json`.
- Titre de partie : « Teil n · titre », préfixé par la compétence quand l’épreuve en regroupe plusieurs (« Sprachbausteine, Teil 2 · … »).
- Consigne servie = consigne imposée + document + consigne de mission + bornes + attributions ; grille de 20 points ramenée aux points de la partie ; transcriptions masquées.
- Présentation = votre `description` éventuelle, la présentation du format (épreuves et minutes, oral, préparation, « Seuil retenu par LinguaKlar : … », corrigé après la remise) et la mention « Sujet original LinguaKlar au format de type … LinguaKlar n’est affilié à aucun organisme certificateur. » (2 000 caractères au plus).

## Documents produits (contrat avec le catalogue, lots X1 et F9)

`level.json` : `{ levelId, format: 6, kind: "mock", source, essai?, partial?, bank, settings, mock: { plannedSubjects: [{ number, format }], formats: { <id>: { format, minutes, writtenMinutes, preparationMinutes, sections, parts } } }, assessments: [], media, modules: [], variants: [{ number, key, label, title, format, file }] }`.

`subject-<n>.json` : `{ number, key, label, title, description, format, totalMinutes, writtenMinutes, sources, audioProfile, layer, sections: [{ section, label, minutes, maxPoints, passPercent, strategies }], parts: [{ id, section, skill, teil, maxPoints, competence, mode, title, estimatedMinutes, instructions, questions, criteria, placements, sharedOptions?, production?, credits? }] }`.

Descripteur `format` (4 Ko au plus, identique à `descripteur()` de `formats.mjs`) : `{ family, id, label, prepares, order, skills: [{ id, label, section }], scoring: { rule: "sections", passPercent } | { rule: "blocks", blocks: [{ id, label, sections, passPercent }] }, oral: { mode: "group"|"pair"|"solo", preparationMinutes }, mention }`. Aucun format confirmé n’emploie la règle `global` (A1 et A2 de Goethe retirés).

Import (`import-content.mjs --bank blancs`) : brouillon de genre `mock` par niveau, `{ kind: "mock", settings, diagnostic: null, modules: [], assessments: [], variants: [{ number, title, description, format, sections, parts: [{ id, section, skill, teil, maxPoints, competence, mode, title, instructions, questions, criteria, placements, sharedOptions? }] }] }` ; chaque question d’une partie `liste` porte toute la liste dans `options` (corrigée comme un choix). `key`, `label`, `estimatedMinutes`, `production`, durées totales restent locaux.

## Sons, images, import (lot G3 et coordinateur)

```bash
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W):/repo" -v "$(pwd -W)/target/linguacap-piper-voices-v3:/voices:ro" -w /repo   linguacap-tts-v3 python -B infra/content/tts/synthesize-v3.py --content /repo/content/de-blancs
PLAYWRIGHT_CHANNEL=msedge node infra/content/render-images.mjs --bank blancs        # essai : --bank essai-blancs
node infra/content/expected-transcripts.mjs target/expected-m.json --bank blancs    # puis reconnaissance vocale (check_audio.py)
node infra/content/check-content.mjs --strict --content content/de-blancs
node infra/content/import-content.mjs --dry-run --bank blancs [--level b1] [--content content/blancs/essai/de-blancs]
node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --bank blancs [--publish]
```
