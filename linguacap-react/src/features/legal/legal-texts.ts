/*
 * Textes juridiques (EVO-016, plan vague 3, §7.6 et Q9) : conditions d'utilisation et politique de confidentialité.
 *
 * CONTENU PROVISOIRE, À VALIDER PAR LE RESPONSABLE PRODUIT. Les passages entre crochets (« [à compléter …] ») attendent une
 * information que seul l'éditeur du service peut fournir. Tant que `LEGAL_TEXTS_VALIDATED` vaut `false`, les pages
 * l'annoncent en tête et les inscriptions publiques restent fermées côté service (réglage `SIGNUP_OPEN` d'Identités).
 *
 * Versions : envoyées avec chaque demande d'inscription (`termsVersion`, `privacyVersion`, format « AAAA-MM ») et
 * enregistrées par Identités ; elles doivent rester égales au réglage `lingua.terms.version` du service.
 */
export const TERMS_VERSION = '2026-12';
export const PRIVACY_VERSION = '2026-12';
/** Passe à `true` quand le responsable produit a validé les deux textes (et seulement alors). */
export const LEGAL_TEXTS_VALIDATED = false;

export type LegalBlock = string | { list: string[] };
export interface LegalSection { id: string; title: string; blocks: LegalBlock[] }
export interface LegalDocument {
  kind: 'terms' | 'privacy';
  path: string;
  title: string;
  version: string;
  summary: string;
  sections: LegalSection[];
}

export const termsDocument: LegalDocument = {
  kind: 'terms',
  path: '/conditions',
  title: 'Conditions d’utilisation',
  version: TERMS_VERSION,
  summary: 'Les règles d’usage de LinguaCap : qui peut s’inscrire, ce que chacun s’engage à faire et ce que LinguaCap garantit.',
  sections: [
    { id: 'objet', title: 'Objet', blocks: [
      'Ces conditions encadrent l’utilisation de LinguaCap, application d’apprentissage des langues (aujourd’hui l’allemand, pour des francophones), éditée par [à compléter : nom et forme de l’éditeur, adresse, numéro d’immatriculation].',
      'En créant un compte ou en l’utilisant, vous acceptez ces conditions et la politique de confidentialité.',
    ] },
    { id: 'acces', title: 'Accès au service', blocks: [
      'On rejoint LinguaCap de deux façons :',
      { list: [
        'par une inscription publique, comme élève autonome ou comme professeur : l’équipe LinguaCap examine chaque demande et l’accepte ou la refuse ;',
        'par l’invitation d’un professeur ou de l’administration, sans examen supplémentaire.',
      ] },
      'Il faut avoir au moins 15 ans pour s’inscrire seul. En dessous, l’accès se fait seulement par l’invitation d’un professeur [à compléter : modalités d’accord du représentant légal].',
      'L’équipe peut refuser une demande d’inscription sans avoir à la motiver ; la demande refusée est effacée aussitôt.',
    ] },
    { id: 'compte', title: 'Votre compte', blocks: [
      { list: [
        'Les informations que vous donnez (nom affiché, adresse e-mail, présentation) doivent être exactes ; votre adresse est vérifiée par un lien envoyé par e-mail.',
        'Votre mot de passe est personnel : ne le communiquez à personne. LinguaCap ne vous le demandera jamais.',
        'Signalez-nous sans attendre tout usage de votre compte que vous n’avez pas autorisé.',
      ] },
    ] },
    { id: 'usage', title: 'Utilisation acceptable', blocks: [
      'En utilisant LinguaCap, vous vous engagez à :',
      { list: [
        'respecter les autres utilisateurs, élèves comme professeurs, dans vos messages, questions et productions ;',
        'ne publier aucun contenu illicite, haineux, violent, discriminatoire ou portant atteinte à la vie privée d’autrui ;',
        'ne pas diffuser les sujets des examens de passage ni les réponses des évaluations ;',
        'ne pas tenter de contourner la sécurité du service, d’accéder aux données d’un autre compte ni d’automatiser son utilisation.',
      ] },
      'Chacun peut signaler un contenu ou un message qui pose problème ; l’équipe l’examine et peut masquer un message.',
    ] },
    { id: 'contenus', title: 'Contenus de LinguaCap', blocks: [
      'Les leçons, exercices, sons, images et examens sont réservés à votre apprentissage personnel dans LinguaCap. Les médias tiers sont publiés sous licence libre et crédités.',
      'Les correspondances avec les certificats connus sont indicatives : LinguaCap n’est affilié à aucun organisme certificateur et ne délivre pas leurs certificats. Un niveau validé dans LinguaCap n’est pas un diplôme.',
    ] },
    { id: 'vos-contenus', title: 'Vos contenus', blocks: [
      'Vous restez titulaire de ce que vous produisez (messages, textes, enregistrements, ressources d’un professeur). Vous autorisez LinguaCap à les conserver et à les montrer aux seules personnes qui en ont besoin pour votre apprentissage : votre professeur, votre correcteur et l’équipe.',
      'Un professeur ne dépose que des ressources dont il détient les droits ou dont la licence permet l’usage avec ses élèves.',
    ] },
    { id: 'disponibilite', title: 'Disponibilité du service', blocks: [
      'LinguaCap est en phase pilote : ses fonctions évoluent et le service peut être interrompu pour maintenance. L’équipe s’efforce de prévenir à l’avance des interruptions prévues.',
    ] },
    { id: 'fin', title: 'Suspension et suppression du compte', blocks: [
      'L’équipe peut désactiver un compte qui ne respecte pas ces conditions, après vous en avoir informé sauf urgence.',
      'Vous pouvez supprimer votre compte à tout moment depuis « Mon profil › Sécurité ». La suppression a lieu 14 jours plus tard et vous pouvez l’annuler d’ici là. Avant, vous pouvez télécharger vos données.',
    ] },
    { id: 'responsabilite', title: 'Responsabilité', blocks: [
      '[À compléter par le responsable produit : limites de responsabilité, garanties, force majeure.]',
    ] },
    { id: 'donnees', title: 'Données personnelles', blocks: [
      'Le traitement de vos données est décrit dans la politique de confidentialité.',
    ] },
    { id: 'modification', title: 'Modification des conditions', blocks: [
      'Chaque version de ces conditions est datée. Une nouvelle version vous est présentée à votre connexion suivante.',
    ] },
    { id: 'contact', title: 'Droit applicable et contact', blocks: [
      '[À compléter : droit applicable, juridiction compétente, médiation de la consommation le cas échéant, adresse de contact.]',
    ] },
  ],
};

export const privacyDocument: LegalDocument = {
  kind: 'privacy',
  path: '/confidentialite',
  title: 'Politique de confidentialité',
  version: PRIVACY_VERSION,
  summary: 'Les données que LinguaCap traite, pourquoi, qui les voit, combien de temps elles sont gardées et comment exercer vos droits.',
  sections: [
    { id: 'responsable', title: 'Responsable du traitement', blocks: [
      '[À compléter : identité et coordonnées du responsable du traitement, et du délégué à la protection des données s’il en est désigné un.]',
    ] },
    { id: 'donnees', title: 'Données traitées', blocks: [
      { list: [
        'Compte : nom affiché, adresse e-mail vérifiée, rôle, langue apprise ou langues enseignées, photo et présentation facultatives. Le mot de passe est confié au service d’authentification : LinguaCap ne le lit jamais.',
        'Inscription : rôle demandé, langues, présentation et lien professionnel d’un professeur, versions des textes acceptées et date d’acceptation, confirmation d’avoir au moins 15 ans.',
        'Apprentissage : objectif, planning, séances, progression, réponses aux exercices, productions écrites et orales, résultats et corrections, carnet de mots et cartes de révision.',
        'Échanges : messages, questions sur le cours, signalements et notifications.',
        'Données techniques : journaux des services (méthode, adresse de la page sans donnée personnelle, statut, durée), sans adresse IP enregistrée par LinguaCap ; contexte joint à un signalement (version de l’application, taille d’écran, navigateur, système).',
      ] },
    ] },
    { id: 'finalites', title: 'Pourquoi nous les traitons', blocks: [
      { list: [
        'fournir le service : compte, parcours, séances, corrections ;',
        'permettre le suivi par votre professeur et votre correcteur ;',
        'protéger le service : vérification anti-robot à l’inscription, limites d’envoi, sécurité des comptes ;',
        'mesurer l’usage du pilote par des statistiques sans nom ;',
        'financer le service par des annonces Google affichées dans votre espace (voir « Publicités ») ;',
        'vous écrire quand c’est nécessaire : inscription validée ou refusée, suppression programmée ou effectuée.',
      ] },
      'Bases légales : [à valider par le responsable produit : exécution du contrat, intérêt légitime, consentement selon les traitements].',
    ] },
    { id: 'destinataires', title: 'Qui y accède', blocks: [
      { list: [
        'vous-même ;',
        'votre professeur référent ou votre correcteur désigné, pour votre parcours, vos productions et vos messages ;',
        'les membres habilités de l’équipe LinguaCap ;',
        'nos prestataires techniques, pour notre compte seulement : Supabase (base de données, authentification, fichiers), Google Cloud Run (services), Cloudflare (relais du site et vérification anti-robot), Resend (courriels) [à compléter : pays d’hébergement et garanties des transferts].',
      ] },
      'Vos données ne sont pas vendues. LinguaCap ne transmet à Google ni votre nom, ni votre adresse, ni votre travail : les annonces sont choisies par Google à partir de la page affichée et de votre navigateur (voir « Publicités »).',
    ] },
    { id: 'durees', title: 'Durées de conservation', blocks: [
      { list: [
        'compte : tant qu’il existe, puis effacement à votre demande ou à celle de l’administration ;',
        'demande d’inscription dont l’adresse n’est pas confirmée : expirée après 7 jours, effacée 30 jours plus tard ; demande refusée ou retirée : effacée aussitôt ;',
        'notifications : 90 jours ; journal des révisions de cartes : 12 mois ; journal des courriels envoyés (sans leur contenu) : 90 jours ;',
        'sauvegardes : 30 jours ; un compte effacé en disparaît au plus tard 30 jours après son effacement ;',
        'journaux techniques des services : [à compléter : durée de conservation de l’hébergeur].',
      ] },
    ] },
    { id: 'suppression', title: 'Ce que devient votre compte supprimé', blocks: [
      'Sont effacés : votre profil (nom, adresse, photo, présentation), votre compte d’authentification, vos messages et vos questions, vos réponses, vos textes et vos enregistrements, votre carnet de mots, vos cartes et les fichiers que vous avez déposés.',
      'Restent, sans lien avec vous : les chiffres (séances faites, scores, dates), rattachés à un identifiant qui ne renvoie plus à personne. Un signalement garde son texte, qui décrit un contenu, mais plus son auteur.',
    ] },
    { id: 'droits', title: 'Vos droits', blocks: [
      { list: [
        'accès et portabilité : « Mon profil › Sécurité › Télécharger mes données » produit un document JSON de vos données ;',
        'rectification : « Mon profil » ;',
        'effacement : « Mon profil › Sécurité › Supprimer mon compte » ;',
        'limitation et opposition : [à compléter : adresse de contact] ;',
        'réclamation auprès de la Commission nationale de l’informatique et des libertés (CNIL).',
      ] },
    ] },
    { id: 'mineurs', title: 'Mineurs', blocks: [
      'L’inscription publique est réservée aux personnes d’au moins 15 ans. En dessous, l’accès passe par l’invitation d’un professeur [à compléter : modalités d’accord du représentant légal].',
    ] },
    { id: 'publicites', title: 'Publicités', blocks: [
      'Votre espace affiche des annonces Google AdSense à quelques emplacements (accueil, bibliothèque, résultats, fin des cartes), jamais pendant un cours, un exercice, un examen ni une vidéo du Ciné-club. L’administration peut les couper pour un compte.',
      'Google peut déposer des cookies et lire des identifiants de votre navigateur pour choisir, limiter et mesurer les annonces ; il agit alors comme responsable de ses propres traitements, décrits dans ses règles de confidentialité. En Europe, au Royaume-Uni et en Suisse, votre choix vous est demandé à votre arrivée : sans votre accord, les annonces ne sont pas personnalisées. Vous pouvez aussi régler les annonces dans les paramètres de votre compte Google.',
      'Pour un élève de moins de 15 ans, les annonces sont demandées avec le traitement des enfants : jamais d’annonce personnalisée. [à valider par le responsable produit]',
    ] },
    { id: 'stockage', title: 'Cookies et stockage dans le navigateur', blocks: [
      'LinguaCap lui-même n’utilise aucun traceur publicitaire ; les annonces de Google en déposent (voir « Publicités »). Le navigateur garde votre session de connexion et quelques préférences d’affichage. La vérification anti-robot de l’inscription est fournie par Cloudflare [à vérifier : informations déposées par ce service]. Les vidéos du Ciné-club passent par le lecteur YouTube sans cookie, chargé seulement après votre accord.',
    ] },
    { id: 'securite', title: 'Sécurité', blocks: [
      'Les échanges sont chiffrés (HTTPS), chaque rôle n’accède qu’à ce dont il a besoin, les fichiers privés ne sont servis que par des adresses temporaires et les mots de passe ne sont jamais lus par LinguaCap.',
    ] },
    { id: 'modification', title: 'Modification de cette politique', blocks: [
      'Chaque version est datée. Une nouvelle version vous est présentée à votre connexion suivante.',
    ] },
  ],
};

export const legalDocuments = { terms: termsDocument, privacy: privacyDocument } as const;

/** « décembre 2026 » pour la version « 2026-12 ». */
export function versionLabel(version: string) {
  const [year, month] = version.split('-').map(Number);
  if (!year || !month) return version;
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
}
