# Charte d’interface LinguaKlar · « Cahier » (décembre 2026)

LinguaKlar est une **application** (pas un site) : écrans denses mais aérés, composants d’application, retours immédiats.
Tout écran doit sembler appartenir au même produit. La charte « Cahier » remplace l’ancienne (bleu vif, dégradés, lueurs) :
**papier et encre, une seule couleur d’accent, des filets plutôt que des ombres, une typographie qui porte le caractère**.
Rien de ce qu’on voit partout dans les interfaces générées : pas d’étincelles, pas de dégradés, pas de halos, pas de verre dépoli.

## Fondations (ne pas redéfinir)

- **Jetons** : [tokens.css](tokens.css).
  - Papier et encre : `--paper` (fond de l’application), `--surface` (cartes), `--surface-2` (fond discret), `--sunken`
    (puces, survols, pistes), `--line`, `--line-strong`, `--ink`, `--ink-2`, `--muted`, `--subtle` ; sur fond encre ou
    accent : `--on-ink`, `--on-ink-muted` ; voile des fenêtres : `--backdrop`.
  - Accent unique, vert sapin : `--brand`, `--brand-600`, `--brand-700`, `--brand-50`, `--brand-100`, `--brand-300` (sur
    fond sombre). Réussite = accent.
  - États sobres : `--warning` / `--warning-50` (ocre, texte `--warning-700`), `--danger` / `--danger-50` (brique, texte
    `--danger-700`). Genres `--der`, `--die`, `--das`
    (convention pédagogique, éteints) : seulement pour der/die/das.
  - Rayons `--r-sm` 4 px, `--r-md` 6 px, `--r-lg` 8 px, `--r-xl` 12 px ; `--r-full` réservé aux avatars, pastilles et puces.
  - Ombres : seulement pour ce qui flotte (menus, tiroirs, dialogues, toasts : `--shadow-md`, `--shadow-lg`). Cartes : filet.
  - Polices : `--font-display` (Source Serif 4 : titres h1/h2, grands chiffres) et `--font-body` (Instrument Sans : tout le
    reste) ; `--font-mono` pour les identifiants.
  - Anciens noms (`--violet`, `--accent`, `--night`, `--canvas`…) : encore définis, mais **ne plus les employer**.
- **Aucune couleur codée en dur** dans les feuilles des écrans : uniquement des jetons (exception : blanc `#fff` sur l’accent).
- **Thème sombre** (EVO-075) : `:root[data-theme='dark']` redéfinit les mêmes jetons (papier anthracite, encre crème,
  accent éclairci) ; [theme.ts](theme.ts) pose `data-theme` (choix gardé dans `localStorage` « linguacap.theme », sinon
  réglage de l’appareil), index.html le pose avant le premier rendu, [ThemePicker.tsx](ThemePicker.tsx) le fait choisir
  (menu du compte, « Mon profil › Préférences »). Un écran qui n’emploie que des jetons est juste dans les deux thèmes ;
  une couleur propre à un écran (flammes de la série…) doit prévoir sa variante `:root[data-theme='dark']`. `--mark-*` :
  couleurs fixes de la miniature du logo ; les avatars gardent des initiales claires.
- **Classes de base** ([styles.css](../styles.css)) : `.btn` + `.btn-primary | .btn-secondary/.btn-outline | .btn-soft |
  .btn-ghost | .btn-danger`, tailles `.btn-sm`, `.btn-lg`, `.btn-block` ; `.icon-button` ; `.text-link` ; `.badge` +
  `.badge-neutral|blue|green|amber|violet|red` ; `.panel` ; `.stat-card` ; champs natifs déjà stylés ; `.inline-message` ;
  `.eyebrow` ; `.page-heading` ; `.sr-only` ; logo complet `<Logo />` (le L, le livre ouvert et « LinguaKlar », encre et vert sapin) et
  miniature `<LogoMark />` (le L et ses deux vagues dans un carré vert) ([Logo.tsx](../components/Logo.tsx)) : les deux
  logos d’origine, recolorés à la charte.
- **Composants** :
  - [ui.tsx](../components/ui.tsx) : `PageHeading`, `StatCard`, `Badge`, `EmptyState`, `ProgressBar`, `Dialog`, `Inspector`.
  - [kit.tsx](kit.tsx) : `Card`, `Tabs`/`TabPanel`, `Segmented`, `Drawer`, `useToast`, `Avatar`, `ProgressRing`, `Callout`,
    `Skeleton`/`SkeletonCard`, `Toolbar`, `SearchField`, `Chip`, `SplitView`, `ListItem`, `Steps`, `Timeline`, `Bars`,
    `Sparkline`, `Facts`, `AudioPlayer`.
  - [LessonContent](../features/pilot/LessonContent.tsx) : tout texte de leçon, consigne ou document pédagogique.

## Règles visuelles « Cahier »

1. **Couleur** : l’écran est en encre sur papier. L’accent vert marque l’action principale, l’élément actif, la progression ;
   il n’habille pas des blocs entiers. Pas plus d’une zone pleine d’accent par écran (le bouton principal). Les états
   (ocre, brique) ne servent qu’aux alertes réelles. Niveaux (A1, A2, B1…), catégories, rôles : **même traitement neutre**
   (pastille encre ou contour), jamais une couleur par niveau.
2. **Interdits** : `linear-gradient` / `radial-gradient` décoratifs (seule exception : le reflet animé des blocs de
   chargement et la piste du lecteur audio, déjà dans le kit), `backdrop-filter`, halos (`box-shadow` colorés ou flous
   décoratifs), motifs de points ou de grille en fond, mots ou formes flottants décoratifs, grandes lettres filigranes,
   icônes « étincelles » (`Sparkles`, `Wand`, `Stars`) : remplacer par une icône qui dit la chose (`Lightbulb`, `Clapperboard`,
   `PenLine`, `ListChecks`…) ou rien.
3. **Surfaces** : cartes blanches, filet `1px var(--line)`, rayon `--r-lg`, sans ombre. Survol d’un élément cliquable : filet
   `var(--ink-2)` (et au plus `translateY(-1px)`). Bandeaux mis en avant (héros d’une page) : `--surface` ou `--surface-2`
   avec filet, éventuellement un filet gauche de 3 px en accent ; **jamais** de bloc sombre ou coloré plein écran.
4. **Icônes** : lucide, `strokeWidth` 1.75 par défaut, couleur `--ink-2` ou `--muted`. Plus de pastilles colorées autour des
   icônes : soit l’icône seule, soit un carré neutre (`.icon-tile` : `--surface-2` + filet).
5. **Typographie** : titres de page et de section (h1, h2) en serif ; titres de carte, libellés, boutons en sans (poids 500
   à 600, **jamais 700/800**). Grands chiffres (statistiques, scores) en serif, chiffres alignés (`font-variant-numeric:
   lining-nums tabular-nums`). Surtitres (`.eyebrow`) : petites capitales espacées, `--muted`. Pas de texte en capitales ailleurs.
6. **Densité** : espacement 1 rem à 1,25 rem entre cartes ; grilles à 2 ou 3 colonnes sur bureau ; contenu jusqu’à 1440 px ;
   les sections se séparent par des filets et des titres, pas par des fonds colorés.
7. **Animations** : courtes et utiles, sans rebond : entrée `.lc-enter` (fondu + 6 px), `.lc-stagger` sur les listes, tiroirs
   qui glissent, onglets dont le trait glisse, barres de progression qui se remplissent, survols en 120 ms. Pas d’animation
   en boucle (pulsations, rotations, halos) hors chargement. `prefers-reduced-motion` est géré globalement.
8. **Responsive** : bureau d’abord (1440, 1280, 1024), puis tablette (768) : aucune barre de défilement horizontale,
   colonnes qui passent à une seule sous ~900 px.
9. **Téléphones et tablettes tactiles : une interface d’application.** Périmètre `(max-width: 760px), (hover: none)
   and (pointer: coarse)` : téléphones, tablettes et appli installée ; le bureau garde le rail et les cartes à filet.
   Cadre dans [workspace.css](../features/workspace/workspace.css), réglages communs à la fin de
   [styles.css](../styles.css), composants dans [app-touch.css](app-touch.css) (EVO-076) :
   - cartes sans filet ni ombre, coins de 16 à 20 px ; un bloc dans un bloc devient un aplat (fond de la page), pas un
     cadre dans un cadre. Une nouvelle carte à filet (`border: 1px solid var(--line)`, fond de surface) s’ajoute à la
     liste d’app-touch.css ; ses états (`.x.is-selected`…) gardent leur filet d’accent ;
   - boutons, étiquettes, onglets et sélecteurs en pastilles ; pas de tuile d’icône dans les en-têtes de carte ;
   - séance : activité de bord à bord sur téléphone, sommaire en pastilles, Précédent / Suivant collés en bas ;
   - tablettes : barre du bas resserrée au centre, panneaux latéraux en feuilles centrées ;
   - bandeau d’installation sur l’accueil de l’espace seulement ;
   - barre du haut à grand titre (le nom de l’écran n’y entre qu’une fois le titre `h1` de la page passé) ; bouton de
     retour sur les écrans de détail ;
   - barre du bas : quatre sections (libellé court `short`) et « Plus », pastille vert clair sous l’icône active ;
     « Plus » et le menu du compte sont des feuilles qui montent du bas ;
   - plein écran, sans barre du bas, pour les écrans de travail : `focusScreens` de
     [WorkspaceFrame](../features/workspace/WorkspaceFrame.tsx) (séance, évaluation, exercice, correction, édition), la
     révision des cartes et la conversation ouverte. Un nouvel écran de travail s’ajoute à `focusScreens` ;
   - un lien de retour dans la page prend la classe `.study-back` : masqué sur téléphone, il sert de destination au
     bouton de retour quand l’écran est ouvert directement ;
   - coins plus ronds (`--r-md` 10 px, `--r-lg` 16 px, `--r-xl` 20 px), cibles tactiles de 44 px, champs en 16 px (pas
     de zoom à la saisie sur iPhone) ; aucune largeur au-delà de l’écran, même pendant une animation (le téléphone
     dézoomerait).

## Formulaires (EVO-148)

Tout nouveau formulaire se construit avec [kit-form.tsx](kit-form.tsx) (styles dans [kit-form.css](kit-form.css)) ; les
champs natifs restants (`input`, `select`, `textarea`, cases, boutons radio, fichier) prennent le même dessin par la section
« Champs » de [styles.css](../styles.css). Composants :

| Besoin | Composant | Notes |
| --- | --- | --- |
| Champ avec libellé, aide, erreur, succès, compteur | `Field` | `children` en fonction reçoit `id`, `aria-describedby`, `aria-invalid` (contrôle à référence, saisie de code) |
| Texte, adresse, téléphone, lien | `TextField` | `icon` à gauche, `suffix` (unité) ou `trailing` (bouton) à droite ; `optional` affiche « Facultatif » |
| Mot de passe | `PasswordField` | bouton « Afficher / Masquer le mot de passe » hors du libellé |
| Nombre | `NumberField` | boutons moins et plus, `onValue(null)` quand le champ est vidé |
| Zone de texte | `TextAreaField` | hauteur qui suit le texte (`maxRows`), `showCount` ou `counter` |
| Liste déroulante | `SelectField` | `options`, `placeholder` (« Choisir… ») |
| Date, heure, date et heure | `DateField`, `TimeField`, `DateTimeField` | sélecteur natif, aux couleurs du thème |
| Case à cocher | `Checkbox` | `description`, `card` (case en carte) |
| Choix exclusif expliqué | `RadioCards`, `RadioList` | vrai bouton radio sur toute la carte ; `badge`, `icon`, `columns` |
| Interrupteur | `Switch` | `input role="switch"` ; `busy` pendant l'enregistrement |
| Choix court | `SegmentedField` | `Segmented` avec libellé de champ |
| Fichier | `FileDrop` | glisser-déposer, aperçu d'une image, « Remplacer », « Retirer », progression |
| Formulaire en étapes | `FormSteps` | étapes faites cliquables ; sur téléphone, seul le libellé en cours |
| Groupes, actions | `FormSection`, `FormActions` | actions empilées (principale en haut) sur téléphone |
| Envoi | `SubmitButton` | `busy` : figé, `aria-busy`, indicateur et `busyLabel` (« Enregistrement… ») |

Règles : un libellé visible par champ (`hideLabel` seulement quand le contexte le dit déjà), « Facultatif » plutôt que
« (facultatif) » dans le libellé, l'erreur sous le champ (qui passe en `aria-invalid`), l'aide toujours visible ; cibles de
44 px sur téléphone et tablette ; états focus, désactivé, lecture seule et erreur en clair et en sombre. Les interrupteurs
propres aux écrans (`.dir-switch`, `.fl-switch`, `.admin-switch`, `.pf-switch`, `.sc-switch`) reprennent le dessin de
`Switch`. Restent hors du kit : la barre de message et les fenêtres de la messagerie (`features/exchanges/`), les jeux et
quiz (`features/games/`, `features/live-quiz/`).

## Règles d’expérience (inchangées)

1. Pas de texte brut en bloc : `ListItem`, `StatCard`, `ProgressRing`, `Bars`, `Sparkline`, `Facts`.
2. Fiches et formulaires dans un `Drawer` ; navigation interne par `Tabs` ou `Segmented` ; liste + détail par `SplitView` ;
   `Dialog` seulement pour confirmer.
3. Retours par `useToast()` ; chargement par `SkeletonCard` ; listes vides par `EmptyState` avec action.
4. Accessibilité : un seul `h1` par écran, boutons d’icône avec `aria-label`, champs avec `label`, contrastes des jetons ;
   ne pas retirer les rôles, libellés et textes utilisés par les recettes (tests Playwright).

## Vérifier visuellement

```bash
node scripts/ui-preview/index.mjs <écran…> --out <dossier>   # captures bureau et mobile (API simulée par fixtures)
npm run dev:mock -- --port <port> --strictPort                # simulateur complet, personas ?as=… (voir mock-api.ts)
```
