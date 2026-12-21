# Banques de l’espace exercices : guide de rédaction (format 6)

L’espace exercices (EVO-045) propose, hors parcours, des **séries d’entraînement** classées par compétence et des **modèles d’épreuves de type certification**. Chaque banque s’écrit en format natif dans `content/exercices/source/<niveau>` ; `infra/content/build-exercices.mjs` la construit au format 6 dans deux racines, une par genre de version du catalogue. On ne modifie jamais les racines générées à la main.

```
content/exercices/README.md                       ce guide
content/exercices/lib.mjs                         aides (réexporte content/b/lib.mjs) : consignes, constructeurs, grilles, sons, images
content/exercices/source/<niveau>/_level.mjs      étiquettes admises, ordre des types, modèles, réglages (lot C0)
content/exercices/source/<niveau>/<type>.mjs      une banque par type : voc, gram, lect, ecout, pron, ecrit, oral (lots R1 à R6)
content/exercices/source/<niveau>/certification-<n>.mjs   un modèle d’épreuves (lots R7, R8)
content/exercices/source/<niveau>/_media.mjs      photos, sons et textes libres ajoutés (lot M1)
content/exercices/source/_essai/a1/               banque d’essai de la recette (deux types, un modèle réduit)
content/exercices/libre/registre.json             registre des fichiers libres des banques (lot M1)
content/de-entrainement/<niveau>/                 sortie, genre practice : un module par type (NN-<niveau>-x-<type>.json)
content/de-certification/<niveau>/                sortie, genre certification : un module par modèle (NN-<niveau>-c-modell-<n>.json)
content/de-entrainement/media/, content/de-certification/media/   sons, images, manifestes et credits.json de chaque racine
```

Plan de référence : `plan-p2.md` §7 et son annexe « Banques » (formats, volumes, épreuves). Les règles de qualité sont celles des cours (`content/b/README.md`, « Qualité attendue »).

## Construire et contrôler (lots de rédaction)

```bash
node infra/content/build-exercices.mjs --essai && node infra/content/check-content.mjs --strict --content content/exercices/essai/de-certification   # exemple complet
node infra/content/build-exercices.mjs --level a1 --only gram --out target/x-preview-r2              # aperçu de son fichier
node infra/content/check-content.mjs --strict --content target/x-preview-r2/de-entrainement          # contrôle de l’aperçu
node infra/content/build-exercices.mjs --level b1 --only certification-1 --out target/x-preview-r8   # un modèle
node infra/content/check-content.mjs --strict --content target/x-preview-r8/de-certification
node infra/content/build-exercices.mjs --level a1 --out target/x-preview                             # niveau complet (tous les fichiers)
```

- `--only` (noms de fichiers sans `.mjs`, séparés par des virgules, ou identifiants de modules) ne lit que ces fichiers : un fichier en cours d’écriture chez un autre lot ne gêne pas. Il exige `--out` et écrit des `level.json` marqués `partial: true` (volumes et ordre du niveau ignorés, import refusé). Le numéro `NN` d’un fichier est le rang du type dans `_level.mjs` (ou le numéro du modèle).
- Une erreur de forme (clé inconnue, identifiant hors motif, étiquette hors liste, production sans grille…) arrête la construction sans rien écrire.
- Un lot de rédaction ne lance **ni synthèse ni rendu** : sons et images sont produits par le lot de génération (G1), voir plus bas. Le contrôle d’un aperçu signale donc « manifeste audio absent » et « images pas encore rendues » : c’est attendu.
- `check-content --strict --content <racine>` contrôle tous les niveaux d’une racine (ou ceux nommés ensuite : `… --content <racine> b1`) : erreurs (forme, identifiants, étiquettes, nombres de questions, durées, explications, marqueurs, grilles, bornes des productions, épreuves) et avertissements (volumes de l’annexe sous 90 %, longueurs des textes et des écoutes, rang et longueur des bonnes réponses, questions ou mots en double, structure des épreuves). Dans un aperçu partiel, volumes et épreuves manquantes ne bloquent pas.
- Signalez dans votre rapport les items à faire relire par un germanophone (au moins 20 % des séries, toutes les épreuves).

## Identifiants (ne changent plus une fois publiés)

| Élément | Entraînement | Certification |
| --- | --- | --- |
| Fichier source | `<type>.mjs` | `certification-<n>.mjs` (n = 1 à 9) |
| Module (construit) | `<niveau>-x-<type>` (`b1-x-gram`) | `<niveau>-c-modell-<n>` (`b1-c-modell-1`) |
| Activité | une série : `<niveau>-x-<type>-<nn>`, deux chiffres (`b1-x-gram-07`), **écrit par l’auteur** | une partie : `<niveau>-c<n>-<épreuve>-<teil>` (`b1-c1-lesen-3`), **calculé** |
| Médias | clé préfixée par l’activité : `b1-x-ecout-03-dialog`, `a1-c1-hoeren-2-ansage` | idem |

Les résultats des élèves sont rattachés à l’identifiant d’activité : une série publiée garde son identifiant, une série retirée ne revient pas sous le même. Types : `voc`, `gram`, `lect`, `ecout`, `pron`, `ecrit`, `oral`. Épreuves : `lesen`, `hoeren`, `schreiben`, `sprechen`.

## Banque d’un type (`<type>.mjs`)

```js
// content/exercices/source/b1/gram.mjs
import { C, bi, choice, fill, order, match } from '../../lib.mjs';

export default {
  type: 'gram',                                  // = nom du fichier
  objective: 'Consolider la grammaire du B1 : subordonnées, relatives, passif, Konjunktiv II…',   // 10 à 500 caractères
  // title (facultatif) : par défaut « Grammatik · Grammaire » ; sources (facultatif) : par défaut « Exercices originaux LinguaKarl. »
  series: [
    { id: 'b1-x-gram-01', title: 'weil, dass, obwohl : le verbe à la fin', tags: ['thema:arbeit', 'gram:obwohl-trotzdem'],
      difficulty: 1, estimatedMinutes: 8,
      lesson: { description: `${C.ergaenzen}\n\nRAPPEL\n…règle courte, exemples…` },
      questions: [ fill('q1', …), order('q2', …), choice('q3', …) /* 6 à 12 questions */ ],
      placements: [] },
  ],
  media: [ /* sons et images des séries */ ],
};
```

Clés d’une série : `id, kind, title, tags, difficulty, estimatedMinutes, competences, lesson, questions, placements, mission, credits`.

- **`title`** : court et parlant (120 caractères), sans marqueur. B2 : en allemand.
- **`tags`** (1 à 6) : `thema:<slug>` (thèmes des modules du cours, liste `themes` de `_level.mjs`), `gram:<slug>` (notions du cours, liste `notions`), `laut:<slug>` (sons, `LAUTE` de `lib.mjs`). Une étiquette hors liste est une erreur. Mettez toujours un `thema:` quand la série se rattache à un thème du cours : la recommandation « thème de la séance en cours » s’appuie dessus (`thema:<identifiant du module de cours sans le niveau ni -atelier>`).
- **`difficulty`** : 1 découverte, 2 consolidation, 3 défi. La liste d’un type est présentée dans l’ordre de difficulté.
- **`estimatedMinutes`** : série de 4 à 16 minutes (10 questions ≈ 8 à 10 min) ; production de 8 à 40 minutes.
- **`lesson.description`** : consigne, puis le texte à lire ou le rappel ; mêmes règles de mise en forme que les cours (puces `• `, intertitres en MAJUSCULES, lignes vides entre paragraphes). `lesson.title` reprend `title`.
- **`questions`** : 6 à 12, toutes avec `explanation`. **`competences`** est déduit du type (et de l’écoute si un son est placé, de l’expression orale s’il y a des `speak`) : ne l’écrivez que pour le changer.
- **`credits`** : chemins `libre/…` du registre pour un texte adapté (Wikinews, Tatoeba) ; la construction ajoute l’attribution à la fin de la description et aux crédits. Licences de texte : CC0, domaine public, CC BY (jamais CC BY-SA, réservé aux médias).

### Production (`ecrit.mjs`, `oral.mjs`)

Une production est une **mission** remise au référent ou au correcteur (sinon auto-évaluation), avec la grille visible avant la remise :

```js
import { GRILLES, adapte } from '../../lib.mjs';
{ id: 'a2-x-ecrit-03', kind: 'mission', title: 'Inviter des amis à un pique-nique', tags: ['thema:beziehungen'], difficulty: 2,
  estimatedMinutes: 20,
  lesson: { description: 'Vous organisez un pique-nique samedi au parc. Vous écrivez un courriel à deux amis.' },
  mission: { oral: null,
    written: { prompt: 'Écrivez un courriel de 40 à 60 mots : dites quand et où, ce que chacun apporte, demandez une réponse.',
      maxChars: 900, minWords: 40 },
    checklist: ['J’écris une formule d’appel et une formule finale.', 'Je donne le jour, l’heure et le lieu.', 'Je demande une réponse.'],
    criteria: adapte(GRILLES.a2.ecrit, { aufgabe: 'Tâche : jour, heure, lieu, ce que chacun apporte, demande de réponse' }) } }
```

Grille de 3 à 5 critères pour 20 points (`GRILLES.<niveau>.ecrit` ou `.oral`, adaptée par `adapte()` sans changer identifiants ni points). Bornes par niveau (`level-profiles.mjs`, `bank.missions`) :

| Niveau | Écrit `minWords` · `maxChars` | Oral `maxSeconds` |
| --- | --- | --- |
| A1 | 5 à 40 mots · 200 à 800 caractères (formulaire, carte, message d’environ 30 mots) | 30 à 120 s |
| A2 | 20 à 70 · 300 à 1 200 (courriel, invitation de 40 à 60 mots) | 45 à 180 s |
| B1 | 50 à 150 · 600 à 2 000 (courriel, forum de 80 à 120 mots) | 60 à 240 s |
| B2 | 100 à 250 · 1 200 à 3 000 (contribution argumentée, lettre formelle de 150 à 250 mots) | 90 à 300 s |

## Modèle de certification (`certification-<n>.mjs`)

Formats publics des épreuves de type Goethe-Zertifikat, telc, ÖSD **imités, jamais copiés** : nombre de parties, durées, types de tâches et barème sont vérifiés sur les pages de présentation des épreuves (lecture seule) ; aucun Modellsatz ni sujet n’est téléchargé, lu ni repris (les sujets rangés dans `resource-langue/` ne sont jamais utilisés). Libellé générique et mention imposée : `MENTION_CERTIFICATION` (« LinguaKarl n’est affilié à aucun organisme certificateur »).

```js
import { C, bi, choice, epreuve, GRILLES, richtigFalsch, son, support } from '../../lib.mjs';
export default {
  model: 1, title: 'Alltag und Freizeit', passPercent: 60,      // title facultatif : module « Modell 1 · Alltag und Freizeit »
  sections: [
    epreuve('lesen', { minutes: 65, strategies: bi('Lesen Sie zuerst die Aufgaben.', 'Lisez d’abord les questions.'), parts: [
      { teil: 1, title: 'Blogbeitrag', estimatedMinutes: 10, lesson: { description: … }, questions: [ /* 3 à 15 items */ ] },
      { teil: 2, title: 'Zeitungsartikel', estimatedMinutes: 20, … },
    ] }),
    epreuve('hoeren', { minutes: 40, strategies: …, parts: [ { teil: 1, …, placements: [support('b1-c1-hoeren-1-ansagen')] } ] }),
    epreuve('schreiben', { minutes: 60, strategies: …, parts: [
      { teil: 1, kind: 'mission', title: 'E-Mail an eine Freundin', estimatedMinutes: 20, maxPoints: 40,
        lesson: { description: … }, mission: { written: { … }, checklist: […], criteria: GRILLES.b1.ecrit } } ] }),
    epreuve('sprechen', { minutes: 15, strategies: …, parts: [
      { teil: 1, kind: 'mission', title: 'Gemeinsam etwas planen', estimatedMinutes: 5, maxPoints: 28,
        lesson: { description: … }, mission: { oral: { prompt: …, maxSeconds: 180 }, checklist: […], criteria: GRILLES.b1.oral },
        placements: [support('b1-c1-sprechen-1-partner')] } ] }),
  ],
  media: [ son('b1-c1-hoeren-1-ansagen', …), son('b1-c1-sprechen-1-partner', …) ],
};
```

- **Quatre épreuves** obligatoires, parties `teil` numérotées 1, 2, 3… sans trou ; le titre affiché devient « Teil 1 · Blogbeitrag ».
- **Barème** : une partie fermée compte un point par item (`maxPoints` calculé = nombre de questions) ; une production a ses `maxPoints` (sa grille de 20 points y est ramenée). Les points d’une épreuve sont la somme de ses parties ; seuil indicatif `passPercent` 60 % par épreuve (modèle et épreuve, 50 à 80).
- **Durées** : `minutes` de l’épreuve (5 à 90) et `estimatedMinutes` de chaque partie (2 à 75), dont la somme reste proche de la durée de l’épreuve.
- **Stratégies** de chaque épreuve (obligatoires) : lire les questions d’abord, repérer les mots-clés, gérer le temps, formules utiles, plan d’une contribution. Marquées comme une consigne du niveau (A1, A2 en français ; B1 `bi()` ; B2 `aide()`).
- **Oral en interaction simulée** : la consigne et les répliques du partenaire sont un son de synthèse placé sur la mission ; l’élève enregistre sa réponse (une remise par partie, 300 s au plus).
- `tags` et `difficulty` sont facultatifs sur une partie (par défaut aucun et 2).

Structure attendue (annexe §5, avertissement si elle diffère) :

| Niveau | Lesen | Hören | Schreiben | Sprechen |
| --- | --- | --- | --- | --- |
| A1 | 3 parties, ≈ 15 items, 25 min | 3, ≈ 15, 20 min | 2 (formulaire ; message d’environ 30 mots), 20 min | 3 (se présenter ; poser des questions ; demander quelque chose), ≈ 15 min |
| A2 | 4, ≈ 20, 30 min | 4, ≈ 20, 30 min | 2 (message court ; courriel d’environ 40 mots), 30 min | 3 (questions sur soi ; raconter ; organiser), ≈ 15 min |
| B1 | 5, ≈ 30, 65 min | 4, ≈ 30, 40 min | 3 (courriel personnel ; forum ; message formel), 60 min | 3 (planifier ensemble ; présentation ; réagir aux questions), ≈ 15 min |
| B2 | 5, ≈ 30, 65 min | 4, ≈ 30, 40 min | 2 (contribution argumentée ; courriel formel), 75 min | 2 (exposé ; discussion), ≈ 15 min |

## Aides de `content/exercices/lib.mjs`

| Aide | Produit |
| --- | --- |
| tout `content/b/lib.mjs` | `bi()`, `aide()`, `C`, `C2`, `choice()`, `fill()`, `order()`, `match()`, `dictation()`, `speak()`, `dictationB2()`, `speakB2()`, `GRIDS` (voir `content/b/README.md`) |
| `niveau('a1')` | `{ K, consigne(de, fr), dictation(), speak(), richtigFalsch(), grilles }` réglés pour le niveau : consignes françaises en A1 et A2, `[fr]` en B1, `[fr?]` en B2 ; `richtigFalsch()` y ajoute à l’affirmation la question du niveau (B1 : « … Richtig oder falsch? [fr] Vrai ou faux ? ») |
| `CONSIGNES.<niveau>` (`K`) | consignes standard aux mêmes clés à tous les niveaux : `lesen`, `hoeren`, `notizen`, `richtigFalsch`, `waehlen`, `ergaenzen`, `ordnen`, `zuordnen`, `diktat`, `sprechen`, `reagieren`, `hoerenWaehlen`, `bild`, `lesenWaehlen` |
| `consigne(niveau, de, fr)` | `fr` (A1, A2), `bi(de, fr)` (B1), `aide(de, fr)` (B2) |
| `richtigFalsch(id, énoncé, 'richtig' \| 'falsch' \| 'nicht', explication, { troisieme: 'text' \| 'gesagt' })` | choix « Richtig », « Falsch » (et « Steht nicht im Text » ou « Wird nicht gesagt ») ; deux choix admis dans une banque ; libellés exclus des contrôles de longueur et de rang (le contrôle signale une même réponse dans plus de 75 % des affirmations) ; énoncé tel quel : en B1 et B2, passez par `niveau()` |
| `GRILLES.<niveau>.ecrit`, `.oral`, `adapte(grille, { id: libellé })` | grilles de 20 points (A1 : 3 et 4 critères en français ; A2 : 4 et 5 ; B1, B2 : `GRIDS` des cours) |
| `son(clé, titre, [[voix, texte, nom?], pause(0.6), …])` | son de synthèse ; voix `sprecherin`, `sprecher`, `frau`, `mann`, `frau2`, `frau3`, `mann2`, `mann3` (jamais MLS) |
| `image(clé, titre, alt, { layout, … })` | image composée (gabarits de `render-images.mjs`, voir `content/README.md`) |
| `support(clé, { questionId?, optionId?, caption? })` | support d’une série ou d’une partie |
| `lignes(…)`, `paragraphes(…)` | texte sur plusieurs lignes ou paragraphes |
| `thema()`, `gram()`, `laut()` ; `LAUTE` | étiquettes ; liste fermée des sons de prononciation |
| `epreuve(section, { minutes, strategies, parts })`, `SECTIONS`, `MENTION_CERTIFICATION` | épreuve d’un modèle ; libellés ; mention de non-affiliation |
| `TYPES`, `TYPE_ORDER` | types (compétence `skill` du catalogue, groupe, titre du module) |

## Règles par niveau

| | A1 | A2 | B1 | B2 |
| --- | --- | --- | --- | --- |
| Consignes, rappels, explications | français, **aucun marqueur** | français, aucun marqueur | allemand simple `bi()` (`[fr]` obligatoire dans chaque énoncé), explications en français | allemand, aide repliée `aide()` (`[fr?]`, jamais `[fr]`), explications en allemand avec aide |
| Texte à lire (`lect`) | 40 à 90 mots (annonces, messages, formulaires) | 80 à 160 | 200 à 400 | 350 à 600 (articles, forums, courriers, textes adaptés) |
| Écoute (`ecout`) | 20 à 60 s | 30 à 90 s | 1 à 2 min | 2 à 3 min |
| Débit des sons | profil `a1-suite` (ralenti) ; dictées et répétitions `a1-debut` | `a2-suite` | `b1-suite` | `b2-suite` |
| `speak` (mots) | 2 à 12 | 2 à 12 | 4 à 16 | 8 à 20 |
| `dictation` (mots) | 25 au plus conseillé | 25 au plus conseillé | 8 à 20 | 8 à 20 |
| Explication (caractères) | 10 à 600 | 10 à 600 | 10 à 700 | 10 à 1 000 |

Toutes les règles de qualité des cours s’appliquent : allemand standard irréprochable (ß, trémas, majuscules), français soigné (« », ’), lexique et grammaire du niveau ou d’avant (une notion nouvelle seulement si la consigne l’explique), **une seule bonne réponse incontestable**, toutes les variantes justes dans `accept`, distracteurs plausibles de longueur et de forme comparables (bonne réponse jamais plus de 1,35 fois plus longue que le plus long distracteur, place variée sur a, b, c, d : le contrôle signale un rang à plus de 40 % dans une série), explication utile (pourquoi c’est juste, pourquoi le distracteur principal est faux), aucune consigne hors application (« prenez une feuille », « avec votre voisin »), aucune marque ni personne réelle, aucun manuel, sujet officiel ni contenu de la Deutsche Welle. Les sons ne contiennent que de l’allemand ; nombres des répétitions acceptés aussi en chiffres.

## Exemples courts par type

```js
// voc (A1) : image et choix, association
choice('q1', K.bild, [['der Apfel', true], ['die Banane'], ['die Birne']], 'Sur l’image : un fruit rond et rouge, der Apfel (la pomme).'),
match('q2', K.zuordnen, [['das Brot', 'le pain'], ['die Milch', 'le lait'], ['der Käse', 'le fromage'], ['das Ei', 'l’œuf']], 'Noms du petit-déjeuner, avec leur article.'),
// … placements: [support('a1-x-voc-02-apfel', { questionId: 'q1' })], media: [image('a1-x-voc-02-apfel', 'Une pomme', 'Une pomme rouge.', { layout: 'single', icon: 'apple' })]

// gram (B1) : trou, ordre
fill('q1', C.ergaenzen, 'Ich lerne Deutsch, [[1]] ich in Wien arbeiten möchte.', ['weil'], 'Cause : weil, verbe conjugué à la fin.'),
order('q2', C.ordnen, [['Obwohl', 'es', 'regnet,', 'gehen', 'wir', 'spazieren.']], 'obwohl : verbe à la fin ; la principale commence par le verbe.'),

// lect (A2) : texte dans la description, vrai ou faux, choix
lesson: { description: lignes(K.lesen, '', 'Liebe Frau Weber,', 'am Montag ist die Praxis geschlossen. …') },
questions: [ richtigFalsch('q1', 'Die Praxis ist am Montag geöffnet.', 'falsch', 'Le message dit « am Montag ist die Praxis geschlossen ».'), … ]

// ecout (B1) : un son par série, transcription après la réponse (par défaut)
placements: [support('b1-x-ecout-04-interview')],
media: [son('b1-x-ecout-04-interview', 'Interview : ein neues Hobby', [['frau', 'Seit wann …', 'Moderatorin'], pause(), ['mann2', '…', 'Herr Brandt']])]
// dictées (B1) : 6 dictation() par série, sons <activité>-<question> créés par la construction
dictation('q1', 'Der Kurs beginnt nächste Woche am Dienstag um neun Uhr.', 'Nächste Woche : sans article ; um neun Uhr.', 'mann2'),

// pron (A2) : répétitions validées, paire minimale à l’écoute
speak('q1', 'Ich möchte fünf Brötchen.', 'ü fermé et arrondi dans fünf ; ö dans möchte.', ['Ich möchte fünf Brötchen.', 'Ich möchte 5 Brötchen.']),
choice('q2', K.hoerenWaehlen, [['Tier'], ['Tür', true], ['Tor']], 'On entend « Tür » : ü, lèvres arrondies comme pour o, langue placée comme pour i.'),
// … placements: [support('a2-x-pron-03-tuer', { questionId: 'q2' })], media: [son('a2-x-pron-03-tuer', 'die Tür', [['sprecher', 'die Tür']])]
```

Exemples par épreuve : voir le modèle d’essai `source/_essai/a1/certification-1.mjs` (une partie par épreuve : message à lire en vrai ou faux, dialogue à écouter, message à écrire, présentation orale avec les questions de l’examinatrice).

## Fichier de niveau (`_level.mjs`, lot C0)

```js
export default {
  levelId: 'b1',
  themes: { arbeit: 'Offre d’emploi et entretien', … },    // thema:<slug> admis
  notions: { 'obwohl-trotzdem': 'concession : obwohl, trotzdem', … },   // gram:<slug> admis
  entrainement: { title, description, order: TYPE_ORDER, settings: { successCriteria, passPercent: 60 } },
  certification: { title, description, models: [1, 2], passPercent: 60, settings: { successCriteria, passPercent: 60 } },
};
```

Un ajout d’étiquette ou de modèle passe par le lot C0. Volumes, longueurs et structure des épreuves sont dans `infra/content/level-profiles.mjs` (bloc `bank` de chaque profil).

## Médias libres (`_media.mjs`, lot M1)

Liste d’ajouts, comme pour les niveaux B : `{ module: 'b1-x-lect', media: [photo], placement: { activity: 'b1-x-lect-05', caption } }`, ou une série complète `{ module: 'b1-x-lect', after: 'b1-x-lect-04', activity: { id: 'b1-x-lect-11', …, credits: ['libre/wikinews/…'] } }`. Photo : `{ key, kind: 'image', title, alt, photo: { file: 'libre/commons/…jpg', crop? }, credit, license, sourceUrl }` ; le fichier figure au registre `content/exercices/libre/registre.json` (`fetch-libre.mjs --registry content/exercices/libre/registre.json`) avec la même empreinte et la même licence, sans personne identifiable. Trente photos au plus par niveau ; gabarits par défaut.

## Génération, contrôle et import (lot G1, coordinateur)

```bash
node infra/content/build-exercices.mjs                                                         # 1. les deux racines, crédits
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W):/repo" -v "$(pwd -W)/target/linguacap-piper-voices-v3:/voices:ro" -w /repo   linguacap-tts-v3 python -B infra/content/tts/synthesize-v3.py --content /repo/content/de-entrainement   # 2. sons (puis de-certification)
PLAYWRIGHT_CHANNEL=msedge node infra/content/render-images.mjs --content content/de-entrainement   # 3. images (puis de-certification)
node infra/content/check-content.mjs --strict --content content/de-entrainement                  # 4. contrôles (puis de-certification)
node infra/content/expected-transcripts.mjs target/expected-x.json --content content/de-entrainement   # 5. textes attendus
MSYS_NO_PATHCONV=1 docker run --rm -v linguacap-whisper-models:/models -v "$(pwd -W)/infra/content/asr:/work:ro"   -v "$(pwd -W)/content/de-entrainement/media/audio:/audio:ro" -v "$(pwd -W)/target:/out" linguacap-asr   python /work/check_audio.py --expected /out/expected-x.json --audio /audio --report /out/asr-x.json   # 6. reconnaissance vocale
node infra/content/import-content.mjs --dry-run --bank entrainement                              # 7. fichiers présents, document < 2 Mo (puis --bank certification)
node infra/content/import-content.mjs --api … --supabase … --publishable-key … --email … --bank entrainement [--level a1] [--publish]
```

La banque d’essai se construit par `node infra/content/build-exercices.mjs --essai` (dans `content/exercices/essai`, sons et images versionnés ; après une modification : `synthesize-v3.py --content /repo/content/exercices/essai/de-certification` et `render-images.mjs --bank essai-certification`) et s’importe par la recette sur la pile locale seulement : `importContent({ api, token, publishable, bank: 'entrainement', base: ESSAI_DIRS.entrainement, publish: true, statePath })`, puis `bank: 'certification', base: ESSAI_DIRS.certification` (`ESSAI_DIRS` de `infra/content/content-lib.mjs`). Contenu : séries `a1-x-gram-01` (6 questions : fill, choice, order, match) et `a1-x-gram-02` (6 questions), production écrite `a1-x-ecrit-01` (grille A1, 3 critères) ; modèle `a1-c-modell-1` : `a1-c1-lesen-1` (4 vrai ou faux, 4 points), `a1-c1-hoeren-1` (3 choix sur un dialogue, 3 points), `a1-c1-schreiben-1` (message, 10 points), `a1-c1-sprechen-1` (présentation avec les questions enregistrées de l’examinatrice, 10 points).
