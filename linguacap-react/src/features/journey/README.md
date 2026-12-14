# Cadre des accueils, charte « Cahier »

Composants partagés des accueils professeur et élève : une expérience plein écran, sans la barre latérale de l’application.
Bureau : **colonne des étapes** à gauche (≈ 24 %, 272 à 360 px) sur papier, séparée de la **scène** par un filet ; une bande de
56 px commune aux deux (logo et intitulé à gauche, actions d’en-tête à droite) reprend le cadre de l’espace. Mobile (≤ 860 px) :
une seule colonne, les étapes deviennent une barre de segments sous la bande du logo, la scène passe dessous et les actions se
collent en bas de l’écran.

Tout s’importe depuis `features/journey` :

```tsx
import {
  JourneyShell, JourneyStage, JourneyQuestion, ChoiceGrid, JourneyActions, JourneyCelebration, type JourneyStep,
} from '../journey';
```

## Exemple

```tsx
const steps: JourneyStep[] = [
  { id: 'language', label: 'Langue', icon: <Languages size={16} /> },
  { id: 'level', label: 'Niveau', icon: <GraduationCap size={16} /> },
  { id: 'done', label: 'Départ', icon: <Flag size={16} /> },
];

<JourneyShell variant="learner" label="Accueil de l’élève" kicker="Votre accueil" steps={steps} current={step}
  celebrate={finished} navLabel="Étapes de l’accueil" onSelectStep={goTo}
  actions={<button type="button" className="btn btn-ghost btn-sm">Se déconnecter</button>}>
  {finished ? (
    <JourneyCelebration title="Bravo Camille, votre parcours est prêt" description="Votre contrat est en vigueur."
      items={[{ icon: <CalendarDays />, label: 'Rythme', value: '3 séances par semaine' }]}>
      <Link className="btn btn-primary btn-lg" to="/espace">Aller à mon accueil</Link>
    </JourneyCelebration>
  ) : (
    <JourneyStage onSubmit={next}>
      <JourneyQuestion stepKey={step} direction={direction} eyebrow="Question 1 sur 2" title="Quel est votre niveau ?"
        description="Une estimation suffit.">
        <ChoiceGrid legend="Niveau" hideLegend value={level} onChange={setLevel} columns={2}
          options={[{ value: 'a1', title: 'Je débute', description: 'Aucune base', icon: <Sprout /> }, …]} />
      </JourneyQuestion>
      <JourneyActions onBack={step === 'language' ? undefined : back} disabled={!level}>
        Continuer <ArrowRight size={18} aria-hidden="true" />
      </JourneyActions>
    </JourneyStage>
  )}
</JourneyShell>
```

## API

| Composant | Rôle | Props principales |
| --- | --- | --- |
| `JourneyShell` | Cadre plein écran (`<dialog>` modal par défaut) : colonne des étapes (logo, intitulé, étapes, contenu `canvas`) + scène. | `variant` (`teacher`/`learner`), `label` (nom accessible), `kicker`, `steps`, `current` (id), `completed?`, `celebrate?`, `navLabel?` (défaut « Étapes de l’accueil »), `onSelectStep?`, `actions?` (en-tête), `canvas?` (contenu sous les étapes, bureau seulement), `words?` (conservé pour compatibilité, sans effet), `modal?` (défaut `true` ; `false` = calque fixe), `leaving?` (fondu de sortie ~300 ms), `children` (scène). |
| `JourneyStage` | Colonne de la scène : question en haut, actions collées en bas. Formulaire si `onSubmit`. | `onSubmit?`, `className?`, `children`. |
| `JourneyPath` | Étapes seules (déjà incluses dans le cadre) : liste numérotée verticale reliée par un filet dont la partie parcourue est verte ; barre de segments en horizontal. Vertical au-dessus de 860 px. | `steps`, `current`, `completed?`, `celebrate?`, `label?`, `onSelect?`, `orientation?` (`auto`/`vertical`/`horizontal`), `intro?`. |
| `JourneyQuestion` | Surtitre, `h1` en serif focalisé à l’arrivée, description, contenu ; transition entre questions (la sortante, clonée et inerte, glisse de 10 px et s’efface ; l’entrante arrive du bas). **Le garder monté et changer `stepKey`** : remonté à chaque étape, il garde l’entrée animée mais pas le fondu croisé. | `stepKey`, `direction?` (`forward`/`back`), `eyebrow?`, `icon?`, `title`, `description?`, `titleId?`, `autoFocus?`, `children`. |
| `ChoiceGrid` | Groupe de cartes blanches à filet (radios ou cases natives), cascade courte, raccourcis 1-9. | `legend`, `hideLegend?`, `options` (`{ value, title, description?, icon?, tag?, tagTone?, disabled? }`), `value`, `onChange`, `multiple?`, `columns?` (1-4), `layout?` (`row`/`tile`), `shortcuts?`. |
| `ChoiceCard` | Une carte seule, pour composer à la main. | `type`, `name?`, `value?`, `checked`, `onChange(checked)`, `title`, `description?`, `icon?`, `tag?`, `tagTone?`, `disabled?`, `shortcut?`, `layout?`. |
| `JourneyActions` | « Retour » + bouton principal ; Entrée déclenche le bouton principal. | `onBack?`, `backLabel?`, `backDisabled?`, `primaryType?` (`submit`/`button`), `onPrimary?`, `disabled?`, `busy?`, `enterKey?`, `hint?`, `children` (texte du bouton = nom accessible). |
| `JourneyCelebration` | Fin : pastille de coche, `h1` focalisé, récapitulatif, actions, suite automatique facultative. | `eyebrow?`, `title`, `description?`, `items?` (`{ icon?, label, value }`), `autoContinue?` (`{ after, label, onContinue }`), `titleId?`, `children`. |
| `JourneyMark` | Le symbole du logo (décor). | `size?`, `glow?` (sans effet). |

`JourneyStep` : `{ id, label, icon?, status?, reachable? }` ; `status` ∈ `done | current | todo | blocked | skipped` (sinon déduit
de `current` et `completed`). Avec `onSelectStep`, une étape `reachable` (hors étape en cours) devient un bouton nommé
« Revenir à l’étape {label}, terminée ».

## Comportements à connaître

- **Avancement** : le filet vert descend jusqu’à l’étape en cours (`transform: scaleY`, ~0,5 s) ; l’étape en cours prend la
  pastille verte pleine, les étapes faites une coche. Pas de voyageur, pas de boucle.
- **Ouverture** (une fois par montage) : le filet se dessine et les étapes apparaissent en cascade (≈ 0,4 s).
- **Typographie** : dans les titres (`JourneyQuestion`, `JourneyCelebration`), un mot composé (« enseignez-vous ») ou suivi de
  « ? ! : ; » ne se coupe pas en fin de ligne ; le texte et le nom accessible sont inchangés.
- **Accessibilité** : la navigation des étapes est une vraie liste (`aria-current="step"`), l’étape est annoncée par une région
  `aria-live` polie, le décor est `aria-hidden`, un seul `h1` (celui de la question ou de la fin). Le cadre s’ouvre en modale dans
  un effet de mise en page pour que le titre reçoive bien le focus.
- **Clavier** : chiffres 1-9 pour choisir (codes `Digit`/`Numpad`, donc aussi en AZERTY), Entrée pour continuer (sauf dans un
  champ de saisie, sur un bouton ou un lien).
- **Réduire les animations** : états finaux immédiats ; `JourneyCelebration` raccourcit de moitié sa suite automatique.
- **Raccourcis de recette** : le filet parcouru porte aussi `welcome-journey-trail` (`is-drawn` dès la deuxième étape) et le
  filet de fond `welcome-journey-origin` (sans animation quand elles sont réduites), pour les tests e2e écrits avec l’ancien
  bandeau `WelcomeJourney`.
- Feuilles : `journey-shell.css`, `journey-path.css`, `journey-scene.css` ; uniquement des jetons de `design/tokens.css`.
