# Banques de quiz LinguaKlar (EVO-156)

Les quiz LinguaKlar du soir (EVO-140, lundi, mercredi et vendredi à 19 h, un quiz par niveau) et les parties rapides entre élèves (EVO-141) tirent leurs questions d’une **banque de quiz** propre à chaque niveau, complétée par des questions construites à partir des cours publiés. Comme un parcours, une banque a un **brouillon**, une **version publiée** et un **historique** de versions retirées ; on revient à une ancienne version en un clic. L’équipe l’enrichit au fil du temps par trois chemins qui aboutissent au même contrôle :

1. l’**outil d’import des cours** (`infra/content/import-content.mjs --quiz`), à partir des sources de ce dossier ;
2. l’**éditeur de l’administration** (Administration › Quiz LinguaKlar › Banques de questions) : questions une à une, ou fichier au format ci-dessous ;
3. l’**API d’import** (`POST /api/v1/catalogue/quiz-banks/import`), avec un compte administrateur ou la **clé de contenu**.

Toutes les questions sont des **questions originales LinguaKlar**. Aucune n’est reprise, traduite ou adaptée d’un manuel, d’un site ou d’un examen (Goethe-Institut, telc, ÖSD, TestDaF, Deutsche Welle ou autre) ; le dossier `resource-langue/` ne sert jamais de source.

```
content/quiz/
  README.md            ce document
  lib.mjs              aides de rédaction : banque(), choix(), vf()
  source/<niveau>.mjs  une banque par niveau (a1, a2, b1, b2)
content/de-quiz/
  <niveau>.json        sortie : document d’import au format 1 (construit, ne pas modifier à la main)
infra/content/
  quiz-lib.mjs         règles partagées (format, limites, contrôles), mêmes messages que le catalogue
  build-quiz.mjs       construction et contrôle
```

## Ce que jouent les quiz

- **Part des cours** (`courseShare`, 20 % par défaut, de 0 à 50 %) : dans un quiz de 10 questions à 20 %, 8 viennent de la banque et 2 des cours publiés du niveau. Si les cours n’en fournissent pas assez, la banque complète, et inversement ; sans banque publiée, le quiz est construit à partir des cours seuls, comme avant.
- **Rotation** : les questions de la banque posées dans un quiz du soir du niveau depuis 28 jours passent après les autres. Une banque de 160 questions couvre ainsi plusieurs semaines de quiz du soir sans répétition, puis les questions reviennent en commençant par les plus anciennes.
- **Variété** : les thèmes alternent, les questions vont des plus faciles aux plus difficiles, l’ordre des réponses change à chaque partie.
- **Mise en service** : une publication est jouée au plus tard une minute après (les quiz déjà programmés gardent leurs questions).
- Les parties rapides (5, 10 ou 20 questions) suivent les mêmes règles.

## Écrire une banque

Chaque source `source/<niveau>.mjs` exporte par défaut `banque('<niveau>', { … })` :

```js
import { banque, choix, vf } from '../lib.mjs';

export default banque('a1', {
  description: 'Questions du soir pour débuter : mots du quotidien, articles, verbes, situations.',
  courseShare: 20,                         // facultatif (20 par défaut)
  note: 'Ajout des questions sur l’heure.', // facultatif : note de version, visible dans l’historique
  questions: [
    // choix(id, thème, difficulté, énoncé, réponses, explication) : la PREMIÈRE réponse est la bonne.
    choix('voc-001', 'vocabulaire', 1, 'Comment dit-on « sept » en allemand ?',
      ['sieben', 'sechs', 'siebzehn', 'neun'], 'sieben : 7. Attention : sechs = 6, siebzehn = 17, neun = 9.'),
    // vf(id, thème, difficulté, affirmation, vrai ou faux, explication)
    vf('voc-005', 'vocabulaire', 1, '« zwölf » veut dire « douze ».', true,
      'zwölf = 12. À retenir aussi : elf = 11, zwanzig = 20.'),
    // Points doublés pour une question difficile (rare) :
    choix('conj-040', 'conjugaison', 3, 'Complétez : « Du … gern Comics. » (lesen)',
      ['liest', 'lest', 'lesst', 'lesen'], 'lesen change de voyelle : du liest, er liest.', { points: 'double' }),
  ],
});
```

- **Identifiant** : minuscules, chiffres et tirets, unique et **stable**. La rotation et la comparaison des versions s’y fient : on corrige une question sans changer son identifiant ; une question nouvelle prend un identifiant neuf. La construction ajoute le préfixe du niveau (`voc-001` devient `a1-voc-001`).
- **Thèmes** : `vocabulaire`, `genre` (articles et pluriels), `grammaire`, `conjugaison`, `expressions` (situations et formules), `culture` (pays germanophones). Aucun thème ne dépasse la moitié de la banque.
- **Difficulté** : 1 (facile), 2 (moyen), 3 (difficile), environ un tiers, deux cinquièmes et un cinquième.
- **Types** : `choice` (2 à 4 réponses, une seule bonne) et `true_false`. Les vrai-faux restent sous 40 % (près de 18 % dans les banques actuelles).

Règles de rédaction :

- Énoncé de 200 caractères au plus, consigne en français, mots allemands entre guillemets français « … » ; réponses de 80 caractères au plus ; explication de 300 caractères au plus, en français, qui dit pourquoi la bonne réponse est juste et corrige le piège principal.
- Le quiz ne montre ni texte, ni son, ni image : pas d’énoncé « d’après le texte », « écoutez » ou « sur la photo ».
- Une seule bonne réponse, sans discussion possible. Les mauvaises réponses sont plausibles (même famille, même forme), sans « toutes les réponses » ni « aucune ». La bonne réponse n’est pas nettement plus longue que les autres.
- Le niveau visé est celui du cadre européen : A1 vocabulaire et présent du quotidien ; A2 passé composé, datif, subordonnées simples ; B1 prétérit, passif, subjonctif II, connecteurs ; B2 nuances, registres, constructions nominales. Pas deux fois la même question d’un niveau à l’autre.
- Faits culturels exacts et durables (pas de chiffre qui change chaque année).

## Construire et contrôler

```bash
node infra/content/build-quiz.mjs                 # toutes les sources : content/de-quiz/<niveau>.json et répartition
node infra/content/build-quiz.mjs --level b1      # un niveau
node infra/content/build-quiz.mjs --check         # contrôle sans rien écrire ; signale un document à reconstruire
node infra/content/import-content.mjs --dry-run --quiz [--level a1]   # documents présents, contrôle, taille (2 Mo au plus)
```

La construction mélange l’ordre des réponses (tirage stable par question : reconstruire ne change rien), numérote les réponses `a` à `d`, nettoie les espaces, puis affiche la répartition par thème, type et difficulté et les **conseils** (avertissements). Elle échoue si une banque ne peut pas être publiée.

## Format 1 du document d’import

Un document par niveau, en JSON (UTF-8), 2 Mo au plus. C’est le corps du champ `bank` de l’API d’import, le fichier que l’éditeur accepte et ce que produit `build-quiz.mjs`.

```json
{
  "format": 1,
  "levelId": "a1",
  "title": "Quiz LinguaKlar · A1",
  "description": "Questions du soir et des parties rapides pour débuter en allemand.",
  "courseShare": 20,
  "note": "Première banque.",
  "questions": [
    {
      "id": "a1-voc-001",
      "kind": "choice",
      "theme": "vocabulaire",
      "difficulty": 1,
      "prompt": "Comment dit-on « sept » en allemand ?",
      "options": [
        { "id": "a", "label": "sechs", "correct": false },
        { "id": "b", "label": "sieben", "correct": true },
        { "id": "c", "label": "siebzehn", "correct": false }
      ],
      "explanation": "sieben : 7. Attention : sechs = 6, siebzehn = 17.",
      "points": "standard"
    },
    {
      "id": "a1-voc-005",
      "kind": "true_false",
      "theme": "vocabulaire",
      "difficulty": 1,
      "prompt": "« zwölf » veut dire « douze ».",
      "answer": true,
      "explanation": "zwölf = 12.",
      "points": "standard"
    }
  ]
}
```

| Champ | Règle |
| --- | --- |
| `format` | `1` (facultatif ; une autre valeur est refusée) |
| `levelId` | niveau du catalogue : `a1`, `a2`, `b1`, `b2` (`c1`, `c2` quand ils existeront) ; obligatoire à l’import |
| `title` | 120 caractères au plus ; obligatoire pour publier |
| `description`, `note` | 2 000 et 300 caractères au plus ; la note ne compte pas dans l’empreinte (changer la note seule ne crée pas de version) |
| `courseShare` | entier de 0 à 50 (pour cent), 20 par défaut |
| `questions` | 1 000 au plus ; **30 au moins pour publier** |
| `questions[].id` | minuscules, chiffres et tirets, 60 caractères au plus, unique |
| `questions[].kind` | `choice` ou `true_false` |
| `questions[].theme` | un des six thèmes |
| `questions[].difficulty` | 1, 2 ou 3 (2 par défaut) |
| `questions[].prompt` | 200 caractères au plus ; deux questions n’ont pas le même énoncé |
| `questions[].options` | `choice` seulement : 2 à 4 réponses `{ id, label, correct }`, `id` de 1 à 8 minuscules ou chiffres, `label` de 80 caractères au plus, une seule `correct: true` |
| `questions[].answer` | `true_false` seulement : `true` (vrai) ou `false` (faux) |
| `questions[].explanation` | 300 caractères au plus (conseillée) |
| `questions[].points` | `standard` (par défaut) ou `double` |

Un champ inconnu, un type faux ou une limite dépassée rendent le document **mal formé** : il est refusé (400, liste des erreurs avec leur place, par exemple « Question 12 : de 2 à 4 réponses dans une liste « options ». »). Un document bien formé mais **incomplet** (énoncé vide, aucune bonne réponse cochée, moins de 30 questions…) s’enregistre en brouillon mais ne se publie pas. Les **conseils** (thème majoritaire, trop de vrai-faux, explication manquante, bonne réponse trop longue, énoncé qui renvoie à un support absent) n’empêchent rien.

## Versions

- Un niveau a au plus **un brouillon** et **une version publiée** ; les versions retirées restent dans l’historique, numérotées 1, 2, 3…
- Une version publiée est **figée** : pour la modifier, on ouvre un brouillon (copie de la version publiée ou de n’importe quelle version de l’historique).
- **Publier** un brouillon complet retire la version publiée précédente.
- **Revenir à une version** retirée publie aussitôt sa copie exacte sous un nouveau numéro (« Retour à la version 3. ») ; l’historique garde tout. Refusé tant qu’un brouillon attend (le publier ou l’abandonner d’abord).
- Chaque version garde son origine (éditeur, import, clé de contenu, retour à une version), son auteur et ses dates. L’éditeur montre l’écart avec la version publiée (questions ajoutées, modifiées, retirées).
- L’éditeur enregistre avec un numéro de **révision** : si le brouillon a changé entre-temps (autre onglet, import), l’enregistrement est refusé (409) et l’éditeur propose de recharger.

## Importer

L’import compare l’**empreinte** du document (titre, présentation, part des cours, questions) à la version publiée et au brouillon du niveau : un document déjà connu ne change rien. On peut donc relancer l’import autant de fois que voulu.

| Issue (`outcome`) | Sens |
| --- | --- |
| `unchanged` | identique à la version publiée : rien à faire |
| `draft_unchanged` | identique au brouillon : rien à enregistrer |
| `draft_saved` | brouillon créé ou remplacé |
| `published` | enregistré et publié (avec `publish`) |
| `would_save`, `would_publish` | essai à blanc (`dryRun`) : ce qui serait fait, rien n’est écrit |

Un brouillon **modifié dans l’éditeur** n’est jamais écrasé par un import sans `replaceDraft` (409) : le travail en cours de l’équipe est protégé. Publier une banque incomplète est refusé (409) et rien n’est écrit.

### 1. Outil d’import des cours

```bash
node infra/content/build-quiz.mjs                                       # 1. documents à jour
node infra/content/import-content.mjs --dry-run --quiz                  # 2. contrôle local, sans appel
node infra/content/import-content.mjs --api https://<site>/api/v1 --supabase https://<projet>.supabase.co \
  --publishable-key <clé publique> --email <administrateur> --quiz --server-dry-run           # 3. essai à blanc par le catalogue
node infra/content/import-content.mjs --api https://<site>/api/v1 --supabase https://<projet>.supabase.co \
  --publishable-key <clé publique> --email <administrateur> --quiz [--level b1] --publish     # 4. import et publication
```

- Le compte doit être administrateur avec le droit « Quiz LinguaKlar » (le chef et la supra-administration l’ont d’office). Le mot de passe est demandé sans écho (ou `LINGUACAP_PASSWORD`) ; `LINGUACAP_TOKEN` peut fournir un jeton de session.
- `--level` limite à un niveau ; sans `--publish`, la banque reste en brouillon ; `--replace-draft` remplace un brouillon modifié dans l’éditeur.
- Avec la clé de contenu, sans compte : `--quiz --content-key` (voir plus bas). La clé est lue dans la variable `LINGUACAP_CONTENT_KEY`, jamais sur la ligne de commande.
- Un niveau refusé n’arrête pas les autres ; l’outil termine en erreur s’il en reste un.
- Pour l’import complet de la production, la ligne à ajouter au script de l’équipe est `node infra/content/import-content.mjs … --quiz --publish` (mêmes options de connexion que les cours), après l’import des cours.

### 2. Éditeur de l’administration

Administration › Quiz LinguaKlar › **Banques de questions** (`/espace/quiz-linguaklar/banques`) : un niveau par carte (version publiée, brouillon, historique). « Importer un fichier » lit un document au format 1, montre l’essai à blanc (issue, écart, points à compléter, conseils) puis enregistre ou publie. L’éditeur d’un brouillon (`/espace/quiz-linguaklar/banques/<id>`) filtre les questions par thème, type ou texte, les modifie une à une avec un aperçu comme dans le quiz, et liste ce qu’il reste à compléter avant de publier.

### 3. API d’import

```http
POST /api/v1/catalogue/quiz-banks/import
Authorization: Bearer <jeton de session>        (administrateur avec le droit « Quiz LinguaKlar »)
Authorization: ContentKey <clé de contenu>      (ou : clé de contenu, sans compte)
Content-Type: application/json

{ "bank": { "format": 1, "levelId": "a1", … }, "dryRun": false, "publish": true, "replaceDraft": false }
```

Réponse 200 :

```json
{
  "levelId": "a1", "levelCode": "A1", "dryRun": false, "outcome": "published",
  "message": "Banque A1 : version 4 publiée (160 questions).",
  "bank": { "id": "…", "number": 4, "status": "published", "questionCount": 160, "source": "content_key", … },
  "publishedNumber": 4,
  "checks": { "publishable": true, "issues": [], "warnings": [], "counts": { "total": 160, … } },
  "changes": { "against": 3, "added": 12, "changed": 3, "removed": 0, "addedIds": ["a1-voc-161", …], … }
}
```

Erreurs : 400 document mal formé (`code: INVALID_INPUT`, `errors` : jusqu’à 50 erreurs) ; 401 session absente ou clé refusée ; 403 sans le droit, ou import par clé non activé ; 409 brouillon de l’éditeur à remplacer, banque incomplète à publier, ou import simultané. Contrat : `contracts/openapi.json` (`importQuizBank` et schémas `QuizBank*`).

## Clé de contenu

La clé de contenu permet d’importer des banques **sans compte** (outil automatisé, script de l’équipe). Elle ne donne accès qu’à cette route : ni lecture, ni éditeur, ni autre contenu. Personne d’autre que le responsable ne la crée ; elle n’est **jamais** écrite dans le dépôt, dans un ticket, ni sur une ligne de commande.

**Créer la clé** (une fois, par le responsable, PowerShell, projet de production) : la clé est tirée au hasard et versée directement dans Secret Manager, sans passer par l’écran ni par un fichier.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))" |
  gcloud secrets create linguacap-content-key --replication-policy=automatic --data-file=-
```

Puis **redéployer Catalogue** avec le script habituel (`infra/pilot/deploy-cloud-run.ps1`) : quand le secret `linguacap-content-key` existe, le script donne au compte de service `linguacap-catalogue` le droit de le lire et le passe à Catalogue dans la variable `LINGUACAP_CONTENT_KEY`. Sans ce secret, rien ne change : l’import par clé répond 403 « L’import par clé de contenu n’est pas activé. » et l’import avec un compte reste possible.

**Utiliser la clé** (poste de l’équipe) : la lire dans Secret Manager vers la variable du processus, le temps de l’import.

```powershell
$env:LINGUACAP_CONTENT_KEY = gcloud secrets versions access latest --secret=linguacap-content-key
node infra/content/import-content.mjs --api https://linguaklar.emichfer.org/api/v1 --quiz --content-key --server-dry-run
node infra/content/import-content.mjs --api https://linguaklar.emichfer.org/api/v1 --quiz --content-key --publish
Remove-Item Env:LINGUACAP_CONTENT_KEY
```

**Changer la clé** (départ d’une personne, doute) : `node -e "…" | gcloud secrets versions add linguacap-content-key --data-file=-`, puis redéployer Catalogue ; l’ancienne est refusée dès le redéploiement. **Couper l’import par clé** : désactiver les versions du secret (`gcloud secrets versions disable <n> --secret=linguacap-content-key`) ou supprimer le secret, puis redéployer.

Règles de la clé :

- 32 caractères au moins (la commande ci-dessus en donne 43), 512 au plus, caractères imprimables sans espace. Une clé plus courte n’active pas l’import.
- Comparée en temps constant ; jamais journalisée (la passerelle ne journalise que méthode, chemin, statut et durée ; Catalogue, le niveau, la version et l’issue) ; jamais renvoyée dans une réponse.
- Les imports par clé sont enregistrés avec l’origine « clé de contenu », sans auteur.
- En recette locale, `infra/pilot/run-local.mjs` tire une clé au hasard à chaque démarrage (fichier `linguacap-recette-content-key` du dossier temporaire, lisible par le seul utilisateur) pour la recette `smoke.mjs`.
