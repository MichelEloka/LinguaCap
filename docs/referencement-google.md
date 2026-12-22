# Référencement Google de LinguaKlar (EVO-107)

Ce document explique ce qui a été fait dans le code pour que Google, Bing et les aperçus de liens lisent correctement le site. Il donne aussi, dans l'ordre, les actions qui reviennent au responsable produit et une estimation honnête des résultats.

L'application s'appelle désormais **LinguaKlar** (« klar » : clair, en allemand). L'ancien nom, LinguaCap, appartient déjà à une autre entreprise. Les titres, les descriptions, les balises de partage, les données structurées et les pages de destination disent LinguaKlar. Les données structurées gardent « LinguaCap » comme autre nom (`alternateName`) pendant la transition.

Le site est servi sur `https://linguaklar.emichfer.org` depuis sa mise en production (EVO-113) ; l'ancien domaine `linguacap.emichfer.org` redirige chaque page (301) vers la même adresse du nouveau (EVO-113). Le passage à un domaine propre est une action à venir (§ 4, étape 11). Les identifiants techniques (`linguacap-…`, `LINGUACAP_…`, dossiers, clés de stockage) ne changent pas.

## 1. En bref

| Avant | Après |
|---|---|
| Une seule page HTML vide pour toutes les adresses. Google devait exécuter le JavaScript pour lire le contenu, et les aperçus de liens (WhatsApp, LinkedIn…) ne voyaient rien. | Chaque page publique est **prérendue à la construction**. Le HTML servi contient déjà le titre, le texte, les liens, la description, l'adresse canonique, les balises de partage et les données structurées. |
| Titre et description posés par le navigateur, sans adresse canonique ni image de partage. | Titre et description uniques par page, canonique absolue, Open Graph et Twitter, image de partage 1200 × 630. |
| Plan du site écrit à la main. | `sitemap.xml` produit à chaque construction, avec la date de mise à jour de chaque page. |
| Vitrine et fiches seulement. | Vitrine enrichie (sections, questions fréquentes), rubrique « Apprendre » reliée, et **4 pages de destination** : `/cours-allemand-en-ligne`, `/allemand-debutant`, `/allemand-a1-a2-b1-b2`, `/preparer-examen-allemand`. |

Pages publiques, toutes listées dans le plan du site :

- `/`
- `/apprendre` et ses 14 fiches
- les 4 pages de destination
- `/application`
- `/conditions` et `/confidentialite`
- `/inscription` et `/connexion`

Seules leur tête (titre, description, balises) est prérendue pour `/inscription` et `/connexion`, car ce sont des formulaires.

## 2. Ce qui a été fait dans le code

### 2.1 Prérendu des pages publiques

- **Où :**
  - `linguacap-react/prerender.ts` : extension de Vite.
  - `linguacap-react/src/prerender/entry-server.tsx` : rendu pour Node.
  - `linguacap-react/src/seo/pages.ts` : la liste des pages.
- **Quand :** à la fin de `npm run build` et de `npm run build:integration` (déploiement), sans navigateur ni nouvelle dépendance. La construction utilise `react-dom/static` et le routeur statique de React Router.
- **Ce qui est produit dans `dist/`** :
  - `accueil.html` : la vitrine.
  - `apprendre.html`, `apprendre/<fiche>.html`.
  - `cours-allemand-en-ligne.html`, etc.
  - `application.html`, `conditions.html`, `confidentialite.html`, `inscription.html`, `connexion.html`.
  - `index.html` : la coquille de l'application, marquée `noindex`.
  - `sitemap.xml`.
- **Garde-fous :** la construction échoue si une page publique :
  - rencontre une erreur de rendu ;
  - n'a pas de route (rendue « Page introuvable ») ;
  - ou n'a pas exactement un titre principal `<h1>`.
- **Cloudflare et le Worker** (`workers/web-proxy`) :
  - `html_handling: auto-trailing-slash` (désormais explicite dans `wrangler.jsonc`) sert `/apprendre` depuis `apprendre.html`, sans redirection.
  - Une adresse inconnue reçoit `index.html`, la coquille non indexée. C'est le comportement d'application d'une seule page, inchangé.
  - Le Worker sert `/` depuis `accueil.html`. `/accueil` et `/accueil.html` sont redirigés (301) vers `/`, pour qu'il n'y ait qu'une adresse pour l'accueil.
- **Espaces connectés** (`/espace…`, `/eleve`, `/professeur`, `/administration`) : ils reçoivent la coquille de l'application, sans contenu de vitrine et avec `noindex`. Ils restent exclus par `robots.txt`.
- **Reprise par l'application, sans flash ni saut de mise en page :**
  - Le navigateur affiche d'abord la page reçue.
  - L'application la reprend ensuite telle quelle (hydratation React). Elle charge d'avance l'écran de la page et annonce son style et son code dans la tête.
  - Les valeurs propres au navigateur sont lues après la reprise : session, appareil, thème du filtre des fiches, adresse du site.
- **Cas où l'application dessine la page autrement** : interface en anglais ou, sur l'accueil, compte connecté sur l'appareil ou application installée.
  - Un petit script de `index.html` masque la page dès le chargement (`data-boot`).
  - L'application la dessine, puis l'affiche.
  - Un visiteur connecté arrive donc dans son espace sans voir passer la vitrine.
  - Si l'application ne démarrait pas, la page redevient visible au bout de 4 secondes.
- **Service worker :** une page prérendue n'est jamais gardée comme coquille hors connexion.

### 2.2 Tête de chaque page

- **Où :**
  - `linguacap-react/src/seo/site.ts` (balises et données structurées) et `head.ts` (mise à jour pendant la navigation).
  - Les têtes elles-mêmes : `features/home/home-seo.ts`, `features/learn/learn-seo.ts`, `features/legal/legal-seo.ts`, `features/landing/landing-pages.ts` et `seo/app-heads.ts`.
- **Contenu de la tête :**
  - titre et description uniques ;
  - `<link rel="canonical">` absolu sur `https://linguaklar.emichfer.org` ;
  - Open Graph (`og:title`, `og:description`, `og:url`, `og:image` 1200 × 630, `og:locale fr_FR`) ;
  - Twitter (`summary_large_image`) ;
  - `lang="fr"`.
- **Image de partage :** `linguacap-react/public/brand/linguaklar-partage.png`, produite par `node scripts/share-image.mjs` (navigateur de Playwright, polices et couleurs du site). Il faut relancer le script pour changer le visuel.
- **Données structurées (JSON-LD, schema.org)**, dans un graphe par page :
  - `EducationalOrganization` LinguaKlar, avec logo et `alternateName` LinguaCap ;
  - `WebSite` ;
  - la page (`WebPage` ou `CollectionPage`) ;
  - le fil d'Ariane (`BreadcrumbList`) ;
  - selon la page :
    - fiches : `Article` + `LearningResource` (niveau, durée, sections enseignées, gratuité) ;
    - `/apprendre` : liste des fiches (`ItemList`) ;
    - `/allemand-a1-a2-b1-b2` : quatre `Course` A1, A2, B1 et B2 ;
    - accueil et pages de destination : questions fréquentes (`FAQPage`), identiques au texte affiché.
- **Navigation dans l'application :** quand on change de page sans recharger, la tête suit : titre, description, canonique et données.

### 2.3 Contenu

- **Vitrine :**
  - titre principal « Apprendre l'allemand en ligne » ;
  - nouvelle section « Du premier mot à l’examen, à votre rythme » qui mène aux 4 pages de destination ;
  - le corps de la vitrine ne cite aucun niveau en dur : il affiche les niveaux publiés du catalogue (règle vérifiée par `tests/levels.spec.ts`) ;
  - 5 questions fréquentes.
- **`/apprendre` :**
  - encart « Par où commencer ? » vers les pages de destination ;
  - chaque fiche se termine par « À lire aussi » (3 fiches proches) et un lien vers la page du niveau.
- **Pages de destination :** texte original de LinguaKlar, qui décrit ce que la plateforme fait réellement.
  - Aucun contenu n'est repris de Goethe, telc, ÖSD, TestDaF, DW ni d'aucun manuel.
  - Les certificats sont seulement nommés, avec la mention de non-affiliation.
  - Elles sont reliées entre elles, aux fiches et à l'inscription.
  - Ce contenu, comme les fiches, reste en français dans l'interface anglaise. Les titres et appels de l'interface autour sont traduits.

### 2.4 Plan du site et robots.txt

- `sitemap.xml` est produit par la construction à partir de la même liste de pages (`src/seo/pages.ts`), avec `lastmod`. Pendant le développement, `/sitemap.xml` est calculé à la demande. Le fichier `public/sitemap.xml` écrit à la main est supprimé.
- `robots.txt` est inchangé et cohérent :
  - pages publiques ouvertes ;
  - espaces et API exclus ;
  - ligne `Sitemap: https://linguaklar.emichfer.org/sitemap.xml`.

### 2.5 Performance (Core Web Vitals)

- Le texte est présent dès le HTML. Le plus grand élément affiché, le titre principal, ne dépend plus du JavaScript.
- Les deux polices du texte et des titres sont préchargées.
- Le style et le code de l'écran de chaque page sont annoncés dans la tête.
- Aucun bloc caché n'est déplacé par script après coup.
- La reprise par l'application ne redessine rien. Un test mesure un décalage de mise en page cumulé inférieur à 0,1.

### 2.6 Publicité

Rien n'a changé : aucun nouvel emplacement et aucun réglage AdSense modifié. La balise `google-adsense-account` reste sur toutes les pages. Les annonces ne sont jamais dans le HTML prérendu ; l'application les ajoute ensuite, comme avant.

### 2.7 Tests

- `tests/seo.spec.ts` vérifie :
  - la liste des pages ;
  - les titres et descriptions : uniques, de longueur utile, au nom LinguaKlar ;
  - les balises de partage et l'image 1200 × 630 ;
  - la forme du JSON-LD : graphe, organisation, site, page, fil d'Ariane, Article, Course, FAQ ;
  - les liens internes des pages de destination ;
  - le plan du site.
- `tests/prerender.spec.ts` construit le site comme en production, le sert par le Worker, puis vérifie :
  - le HTML reçu par un robot : H1, description, canonique, JSON-LD ;
  - la coquille `noindex` de `/espace` ;
  - dans le navigateur, une reprise sans remplacer le contenu, sans erreur ni décalage, et le cas de l'interface anglaise.
- `tests/proxy.spec.ts` vérifie que `/` sert la vitrine et que `/accueil` est redirigé vers `/`.

## 3. Entretien

- **Modifier une fiche ou une page :**
  - Mettez à jour sa date : `updated` dans sa tête, ou la table `modified` de `learn-seo.ts` pour une fiche.
  - C'est cette date qui part dans le plan du site.
- **Ajouter une page publique :** trois endroits, que `tests/seo.spec.ts` contrôle :
  - la liste de `src/seo/pages.ts` ;
  - `isPublicPath` dans `src/seo/site.ts` ;
  - la route dans `src/app/App.tsx`.
- **Ajouter un réseau social :** ajoutez son adresse dans `sameAs` de `organizationData()` (`src/seo/site.ts`).
- **Niveaux cités :** les titres, les descriptions, l'image de partage, la rubrique « Apprendre » et les pages de destination citent les niveaux A1 à B2, publiés en production depuis la version v2026.12.10.1. Si un niveau est retiré ou ajouté (C1…), revoyez ces textes (`*-seo.ts`, `landing-pages.ts`, `scripts/share-image.mjs`).
- **Prix décidés :** ajoutez `offers` aux quatre `Course` (`landing-pages.ts`). Sans prix, Google ne montre pas la fiche « cours » enrichie.
- **Changement de domaine :**
  - `siteOrigin` dans `src/seo/site.ts` et dans le Worker ;
  - les routes de `wrangler.jsonc` ;
  - la ligne `Sitemap:` de `robots.txt` ;
  - le texte de l'image de partage.

## 4. Actions du responsable produit, dans l'ordre

1. **Déployer, puis vérifier.**
   - Ouvrez `view-source:https://linguaklar.emichfer.org/` : le texte de la vitrine, `<link rel="canonical"` et `application/ld+json` doivent apparaître.
   - Ouvrez `https://linguaklar.emichfer.org/sitemap.xml` : 25 adresses.
   - Ouvrez `https://linguaklar.emichfer.org/espace` : `noindex` dans la source.
2. **Créer la propriété de domaine dans Google Search Console.** Elle couvre `linguaklar.emichfer.org`, et plus tard tout sous-domaine.
   1. Sur <https://search.google.com/search-console>, choisissez « Ajouter une propriété », puis « Domaine », et saisissez `emichfer.org`.
   2. Copiez la valeur `google-site-verification=…` proposée.
   3. Dans Cloudflare, ouvrez `emichfer.org`, puis DNS, puis « Records » et « Add record ». Remplissez Type `TXT`, Name `@`, Content = la valeur copiée, TTL Auto, puis enregistrez.
   4. Revenez dans Search Console et cliquez sur « Valider ». Selon le délai du DNS, cela peut prendre de quelques minutes à quelques heures ; réessayez plus tard si besoin.
3. **Soumettre le plan du site.** Dans Search Console, ouvrez Sitemaps et saisissez `https://linguaklar.emichfer.org/sitemap.xml`, puis Envoyer.
4. **Demander l'indexation des pages clés.** Le quota est d'une dizaine de demandes par jour.
   1. Ouvrez « Inspection de l'URL » et collez l'adresse.
   2. Lancez « Tester l'URL en direct » et vérifiez que la capture montre la page.
   3. Cliquez sur « Demander une indexation ».
   4. Commencez par `/`, `/apprendre`, `/cours-allemand-en-ligne`, `/allemand-debutant`, `/allemand-a1-a2-b1-b2` et `/preparer-examen-allemand`, puis faites quelques fiches les jours suivants.
5. **Bing Webmaster Tools.**
   1. Sur <https://www.bing.com/webmasters>, choisissez « Importer depuis Google Search Console ». C'est le plus rapide : le site et le plan sont repris.
   2. Vérifiez que le plan du site est bien pris en compte.
   3. Bing alimente aussi DuckDuckGo, Ecosia, Qwant (en partie) et Yahoo.
6. **Contrôler les résultats enrichis et les aperçus.**
   - <https://search.google.com/test/rich-results> : testez `/` (organisation, FAQ), une fiche (Article, fil d'Ariane) et `/allemand-a1-a2-b1-b2` (cours).
   - Les FAQ ne s'affichent plus en résultat enrichi que pour des sites officiels ou de santé, depuis 2023. Les données restent utiles à Google, mais n'attendez pas ce format.
   - Aperçus de partage : <https://developers.facebook.com/tools/debug/> et <https://www.linkedin.com/post-inspector/>.
7. **Google Business Profile.** Ce n'est pas pertinent tant que LinguaKlar n'a pas d'adresse où recevoir des élèves : Google le réserve aux entreprises qui ont un contact en personne. Une activité 100 % en ligne n'y a pas droit.
8. **Obtenir des liens entrants**, de qualité et sans en acheter. Ils pèsent le plus pour les recherches génériques.
   - Écoles partenaires et professeurs inscrits : un lien vers LinguaKlar depuis leur site ou leur profil.
   - Comités de jumelage franco-allemands, associations, centres de langues d'universités et lycées : leurs pages de ressources.
   - Annuaires et comparatifs d'outils pour apprendre les langues.
   - Articles invités sur des blogs d'expatriation ou de voyage en Allemagne.
   - Réponses utiles, non publicitaires, sur des forums (Reddit r/German, groupes Facebook d'apprenants).
   - Lancement sur Product Hunt, et un communiqué local.
9. **Réseaux sociaux.**
   - Créez les comptes LinguaKlar (LinkedIn, Instagram, YouTube ou TikTok avec des mini-leçons tirées des fiches, Facebook).
   - Mettez-y le lien du site.
   - Envoyez les adresses des profils pour qu'elles soient ajoutées dans `sameAs`.
10. **Publier régulièrement.**
    - Ajoutez une ou deux fiches par mois, chacune sur une vraie question d'apprenant : datif, verbes irréguliers, Goethe B1, articles, etc.
    - Dans Search Console, ouvrez Performances, puis Requêtes, pour repérer ce qui est cherché.
    - Mettez à jour les pages qui montent.
11. **Domaine propre au nouveau nom (à venir).**
    - Réservez par exemple `linguaklar.com` ou `linguaklar.fr`, et ajoutez-le au Worker comme domaine personnalisé.
    - Passez `siteOrigin` au nouveau domaine (§ 3).
    - Redirigez chaque adresse de `linguaklar.emichfer.org` en 301 vers la même adresse du nouveau domaine, et gardez ces redirections au moins un an.
    - Déclarez la nouvelle propriété dans Search Console, puis utilisez l'outil « Changement d'adresse ».
    - Soumettez le nouveau plan du site.
12. **Suivre chaque semaine.**
    - Dans Search Console : Pages (indexation), Performances, Signaux Web essentiels.
    - <https://pagespeed.web.dev/> sur `/` et une fiche, sur mobile.

## 5. Estimation honnête

- **« LinguaKlar » :** le nom est unique. Une fois le site indexé, la première place est réaliste en **quelques jours à quelques semaines**, surtout avec la propriété Search Console et quelques profils sociaux qui pointent vers le site. Le passage au domaine propre fera perdre un peu de temps : les redirections 301 transmettent l'essentiel, mais Google met quelques semaines à basculer.
- **« LinguaCap » :** le nom appartient à une autre entreprise. Il ne faut pas chercher à se placer dessus : `alternateName` sert seulement à relier l'ancien nom au nouveau pendant la transition.
- **Recherches de longue traîne :** par exemple « prépositions mixtes allemand wo wohin », « parfait allemand haben ou sein » ou « se présenter en allemand A1 ». Des fiches claires et originales peuvent apparaître en première page en **quelques semaines à quelques mois**.
- **Recherches génériques :** par exemple « apprendre l'allemand en ligne » ou « cours d'allemand en ligne ».
  - La concurrence est très forte : Babbel, Duolingo, Busuu, Goethe-Institut, Preply, italki, Superprof, Assimil, etc.
  - Ce sont des sites anciens qui ont des milliers de liens entrants.
  - **La première place n'est pas garantie et demande des mois, plus souvent un an ou davantage**, avec des liens entrants et du contenu régulier.
  - Le travail technique fait ici est la base nécessaire, mais il ne suffit pas à lui seul.
