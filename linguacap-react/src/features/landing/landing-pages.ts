/**
 * Pages publiques de destination (EVO-107) : une page par grande recherche (cours d'allemand en ligne avec un
 * professeur, allemand pour débutants, niveaux A1 à B2, préparation d'un examen). Texte original de LinguaKlar, écrit
 * pour les francophones, qui décrit ce que la plateforme propose réellement ; aucun contenu repris d'un organisme de
 * certification, d'un manuel ou d'un média. Les certificats sont seulement nommés, avec la mention de non-affiliation.
 *
 * Comme les fiches, ce contenu est affiché en français dans les deux interfaces (`translate="no"`, hors du relevé des
 * textes). Dans un paragraphe, `[texte](/adresse)` devient un lien interne.
 */
import { absoluteUrl, faqData, organizationId, type Faq, type LandingPath, type PageHead } from '../../seo/site';

export interface LandingSection {
  id: string;
  title: string;
  paragraphs: string[];
  list?: string[];
  table?: { caption: string; head: string[]; rows: string[][] };
  /** Fiches gratuites liées à la section (adresses courtes des fiches). */
  guides?: string[];
}

export interface LandingPage {
  head: PageHead & { path: LandingPath };
  eyebrow: string;
  title: string;
  intro: string;
  sections: LandingSection[];
  faq: Faq[];
  /** Fiches proposées pour commencer, en bas de page. */
  guides: string[];
  /** Mention affichée sous l'introduction (non-affiliation aux organismes certificateurs). */
  notice?: string;
}

const updated = '2026-12-16';
const affiliation = 'LinguaKlar n’est affilié à aucun organisme certificateur et ne délivre pas ces certificats : les équivalences sont indicatives.';

/** Texte d'un paragraphe sans ses liens (données structurées, descriptions). */
export const plainText = (text: string) => text.replace(/\[([^\]]+)\]\((\/[^)]*)\)/g, '$1');

const crumbs = (path: string, name: string) => [{ name: 'Accueil', path: '/' }, { name, path }];

const teacherPage: LandingPage = {
  head: {
    path: '/cours-allemand-en-ligne',
    title: 'Cours d’allemand en ligne avec un professeur · LinguaKlar',
    description: 'Des cours d’allemand en ligne avec un professeur qui suit vos séances, corrige vos évaluations et adapte votre planning, du niveau A1 au niveau B2.',
    updated,
    breadcrumbs: crumbs('/cours-allemand-en-ligne', 'Cours d’allemand en ligne'),
  },
  eyebrow: 'Cours d’allemand en ligne',
  title: 'Cours d’allemand en ligne avec un professeur',
  intro: 'Sur LinguaKlar, vous apprenez l’allemand à votre rythme dans un parcours construit pour vous, et un professeur suit vos progrès : '
    + 'il voit vos résultats, corrige vos évaluations et vous répond. Les cours sont écrits pour les francophones, du niveau A1 au niveau B2.',
  sections: [
    {
      id: 'deroulement',
      title: 'Comment se déroulent les cours',
      paragraphs: [
        'Tout commence par votre point de départ : un test de niveau à l’ouverture du compte, ou un départ de zéro si vous débutez. '
          + 'Vous fixez ensuite votre objectif, le niveau visé et une date, puis vos jours d’étude : LinguaKlar répartit les séances jusqu’à cette date.',
        'Chaque séance tient en quelques minutes : une leçon, une écoute, puis des exercices corrigés tout de suite. Une séance manquée ? '
          + 'Le planning se réorganise pour tenir votre date.',
      ],
      list: [
        'Un test de niveau, ou un parcours qui part de zéro pour les débutants',
        'Un objectif clair : niveau visé, date cible et jours d’étude',
        'Des séances courtes, avec des voix natives et des exercices corrigés',
        'Un planning qui s’adapte quand la vie déborde',
      ],
    },
    {
      id: 'professeur',
      title: 'Ce que fait votre professeur',
      paragraphs: [
        'Votre professeur ne se contente pas de donner un cours : il vous accompagne sur la durée. Il voit votre avancement séance après séance, '
          + 'repère un retard, corrige vos évaluations et vos productions écrites et orales, et ajoute ou modifie des séances selon vos besoins.',
        'Vous échangez avec lui par messages, et vous pouvez lui poser une question sur un point précis d’une leçon. Un contrat d’engagement, '
          + 'discuté ensemble, fixe votre objectif et votre rythme.',
      ],
      list: [
        'Il suit vos résultats et vos séances',
        'Il corrige vos évaluations, à l’écrit comme à l’oral',
        'Il adapte vos séances et votre planning',
        'Il répond à vos messages et à vos questions sur le cours',
      ],
    },
    {
      id: 'choisir',
      title: 'Choisir son professeur d’allemand',
      paragraphs: [
        'L’annuaire présente les professeurs : leurs langues, les niveaux qu’ils accompagnent, le nombre d’élèves qu’ils suivent et les avis de leurs élèves. '
          + 'Vous envoyez une demande au professeur de votre choix ; une fois acceptée, il devient votre professeur et voit votre parcours.',
        'Vous préférez commencer seul ? Le parcours, les exercices, les cartes de révision et les examens blancs fonctionnent sans professeur : '
          + 'vous pourrez en choisir un plus tard.',
      ],
    },
    {
      id: 'tout-en-ligne',
      title: 'Un cours d’allemand en ligne complet',
      paragraphs: [
        'Les leçons s’écoutent avec des voix natives, à vitesse réglable. Au micro, LinguaKlar vérifie votre prononciation et vos répétitions à voix haute. '
          + 'Les cartes de révision reprennent les mots déjà vus, le Ciné-club entraîne l’oreille, et les examens blancs préparent aux certifications.',
        'LinguaKlar s’installe aussi sur téléphone, depuis le navigateur, et reste utilisable hors connexion : la progression vous suit '
          + 'de l’ordinateur au téléphone. Voir [l’application mobile](/application).',
      ],
      guides: ['quinze-minutes-par-jour', 'niveaux-a1-a-b2'],
    },
  ],
  faq: [
    {
      question: 'Les cours ont-ils lieu en visioconférence ?',
      answer: 'Non : vous suivez vos séances quand vous le souhaitez, et votre professeur vous accompagne à distance. Il suit vos résultats, '
        + 'corrige vos évaluations et échange avec vous par messages.',
    },
    {
      question: 'Peut-on apprendre l’allemand en ligne sans professeur ?',
      answer: 'Oui. Le parcours, les exercices corrigés, les cartes de révision et les examens blancs fonctionnent sans professeur. '
        + 'Vous pouvez en choisir un dans l’annuaire à tout moment.',
    },
    {
      question: 'À partir de quel niveau peut-on commencer ?',
      answer: 'Dès le premier jour : un débutant complet commence au début du niveau A1, sans test. Les autres passent un test de niveau '
        + 'et commencent là où ils en sont, jusqu’au niveau B2.',
    },
    {
      question: 'Je suis professeur d’allemand : puis-je utiliser LinguaKlar ?',
      answer: 'Oui. Créez un compte professeur, indiquez vos langues, vos niveaux et vos disponibilités, puis suivez vos élèves : '
        + 'avancement, alertes, corrections et messages au même endroit.',
    },
  ],
  guides: ['se-presenter', 'genre-des-noms', 'accusatif-et-datif'],
};

const beginnerPage: LandingPage = {
  head: {
    path: '/allemand-debutant',
    title: 'Allemand pour débutants : par où commencer ? · LinguaKlar',
    description: 'Débuter en allemand pas à pas : alphabet et sons, premiers mots, phrases simples et grammaire de base, dans un parcours A1 pour francophones.',
    updated,
    breadcrumbs: crumbs('/allemand-debutant', 'Allemand pour débutants'),
  },
  eyebrow: 'Allemand pour débutants',
  title: 'Apprendre l’allemand quand on débute',
  intro: 'Pas besoin de bases pour commencer : déclarez-vous débutant et votre parcours part de zéro, avec l’alphabet, les sons et les premiers mots. '
    + 'Les explications sont en français, les exemples sont traduits et chaque exercice est corrigé tout de suite.',
  sections: [
    {
      id: 'premiers-pas',
      title: 'Les premiers pas en allemand',
      paragraphs: [
        'Le niveau A1 pose les fondations : entendre et prononcer les sons propres à l’allemand, retenir les mots avec leur article, '
          + 'construire des phrases simples et comprendre ce qu’on vous dit lentement et clairement.',
      ],
      list: [
        'L’alphabet et les sons qui n’existent pas en français : ä, ö, ü, ch, le r et le h',
        'Les premiers mots, toujours appris avec leur article : der, die ou das',
        'Saluer, se présenter, poser des questions simples',
        'Les nombres, l’heure et les dates',
        'La place du verbe, la règle qui organise toute la phrase allemande',
      ],
      guides: ['prononciation', 'genre-des-noms', 'se-presenter', 'verbe-en-deuxieme-position', 'heure-et-dates'],
    },
    {
      id: 'methode',
      title: 'Une méthode pensée pour les francophones',
      paragraphs: [
        'Les leçons partent de ce que vous connaissez déjà : quand l’allemand ressemble au français, on s’en sert ; quand il s’en éloigne '
          + '(trois genres, des cas, un verbe qui change de place), on vous le signale avec des exemples traduits.',
        'Au niveau A1, les enregistrements sont lus plus lentement pour bien distinguer chaque son. Vous répétez à voix haute, '
          + 'et le micro vérifie votre prononciation.',
      ],
    },
    {
      id: 'rythme',
      title: 'Combien de temps pour atteindre le niveau A1 ?',
      paragraphs: [
        'Le temps nécessaire dépend surtout de votre régularité. Vous choisissez une date cible et vos jours d’étude : '
          + 'LinguaKlar répartit les séances jusqu’à cette date et réorganise le planning si vous en manquez une.',
        'Quelques minutes chaque jour valent mieux qu’une longue séance par semaine : la fiche '
          + '[Progresser avec 15 minutes par jour](/apprendre/quinze-minutes-par-jour) explique comment s’y tenir.',
      ],
    },
    {
      id: 'apres-a1',
      title: 'Et après le niveau A1 ?',
      paragraphs: [
        'À la fin du niveau A1, un examen de passage vérifie vos acquis. Vient ensuite le A2 : raconter au passé, parler de son quotidien, '
          + 'se débrouiller dans les situations courantes. Le parcours continue jusqu’au B2 : voir [les niveaux A1, A2, B1 et B2](/allemand-a1-a2-b1-b2).',
      ],
    },
  ],
  faq: [
    {
      question: 'L’allemand est-il difficile pour un francophone ?',
      answer: 'L’allemand demande surtout de la régularité. Certains points sont nouveaux pour un francophone, comme les trois genres, '
        + 'les cas et la place du verbe ; en revanche, la prononciation est assez régulière et beaucoup de mots se devinent.',
    },
    {
      question: 'Faut-il passer le test de niveau quand on débute ?',
      answer: 'Non. Si vous n’avez jamais appris l’allemand, déclarez-vous débutant : votre parcours commence au début du niveau A1, sans test.',
    },
    {
      question: 'Combien de minutes par jour faut-il prévoir ?',
      answer: 'Une séance tient en quelques minutes. Quinze minutes régulières suffisent pour avancer : c’est la constance qui fait progresser.',
    },
  ],
  guides: ['genre-des-noms', 'prononciation', 'se-presenter'],
};

/** Niveaux proposés, du A1 au B2 : ce que l'on apprend à chacun (CECRL). */
const levels = [
  {
    code: 'A1', title: 'Niveau A1 : les bases',
    text: 'Comprendre et utiliser des expressions familières, se présenter, parler de soi et de son quotidien en phrases simples, '
      + 'à condition que l’interlocuteur parle lentement.',
    list: ['Alphabet, sons et prononciation', 'Articles et genre des noms', 'Présent des verbes courants et place du verbe', 'Nombres, heure, dates et questions simples'],
    guides: ['genre-des-noms', 'verbe-en-deuxieme-position', 'prononciation'],
  },
  {
    code: 'A2', title: 'Niveau A2 : se débrouiller au quotidien',
    text: 'Raconter au passé, décrire son environnement et se débrouiller dans les situations courantes : achats, transports, '
      + 'restaurant, rendez-vous.',
    list: ['Le parfait avec haben ou sein', 'Accusatif et datif', 'Verbes à particule séparable et verbes de modalité', 'Comparer et décrire'],
    guides: ['accusatif-et-datif', 'parfait-haben-sein', 'verbes-separables'],
  },
  {
    code: 'B1', title: 'Niveau B1 : gagner en autonomie',
    text: 'Relier ses idées, donner son avis et le justifier, raconter une expérience et se débrouiller seul en voyage, '
      + 'au travail ou dans ses démarches.',
    list: ['Subordonnées et connecteurs', 'Prépositions mixtes : wo ? ou wohin ?', 'Prétérit des verbes courants', 'Propositions relatives'],
    guides: ['subordonnees-weil-dass-wenn-ob', 'prepositions-mixtes'],
  },
  {
    code: 'B2', title: 'Niveau B2 : nuancer et argumenter',
    text: 'Comprendre l’essentiel de textes complexes, argumenter, nuancer sa pensée et échanger avec aisance '
      + 'avec des germanophones.',
    list: ['Konjunktiv II : politesse, souhaits et hypothèses', 'Voix passive', 'Discours rapporté', 'Connecteurs de l’argumentation'],
    guides: ['konjunktiv-2'],
  },
] as const;

const levelsPath = '/allemand-a1-a2-b1-b2';

const levelsPage: LandingPage = {
  head: {
    path: levelsPath,
    title: 'Cours d’allemand A1, A2, B1 et B2 : les niveaux · LinguaKlar',
    description: 'Les cours d’allemand LinguaKlar du A1 au B2 : ce que vous apprenez à chaque niveau, le test pour bien démarrer et l’examen de passage pour valider.',
    updated,
    breadcrumbs: crumbs(levelsPath, 'Niveaux A1 à B2'),
    data: [{
      '@type': 'ItemList',
      '@id': `${absoluteUrl(levelsPath)}#cours`,
      name: 'Cours d’allemand du niveau A1 au niveau B2',
      itemListElement: levels.map((level, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'Course',
          '@id': `${absoluteUrl(levelsPath)}#cours-${level.code.toLowerCase()}`,
          url: `${absoluteUrl(levelsPath)}#niveau-${level.code.toLowerCase()}`,
          name: `Cours d’allemand niveau ${level.code}`,
          description: level.text,
          provider: { '@id': organizationId },
          inLanguage: 'fr-FR',
          educationalLevel: `${level.code} (CECRL)`,
          about: { '@type': 'Language', name: 'Allemand', alternateName: 'de' },
          teaches: [...level.list],
          ...(index > 0 ? { coursePrerequisites: `Niveau ${levels[index - 1].code} en allemand` } : {}),
          hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'Online' },
        },
      })),
    }],
  },
  eyebrow: 'Niveaux A1, A2, B1 et B2',
  title: 'Cours d’allemand du niveau A1 au niveau B2',
  intro: 'LinguaKlar propose quatre niveaux d’allemand, alignés sur le Cadre européen commun de référence pour les langues (CECRL). '
    + 'Un test vous place au bon niveau ; un examen de passage valide chaque niveau avant le suivant.',
  sections: [
    ...levels.map((level): LandingSection => ({
      id: `niveau-${level.code.toLowerCase()}`, title: level.title, paragraphs: [level.text], list: [...level.list], guides: [...level.guides],
    })),
    {
      id: 'test-de-niveau',
      title: 'Le test de niveau pour bien démarrer',
      paragraphs: [
        'À l’ouverture du compte, un test situe votre niveau et le parcours commence au bon endroit, sans refaire ce que vous savez déjà. '
          + 'Vous débutez ? Déclarez-vous débutant : pas de test, le parcours part du début du A1. Voir [l’allemand pour débutants](/allemand-debutant).',
      ],
    },
    {
      id: 'examen-de-passage',
      title: 'Valider un niveau : l’examen de passage',
      paragraphs: [
        'À la fin de chaque niveau, un examen de passage exigeant, proposé en plusieurs variantes, vérifie que les acquis sont solides avant de passer au niveau suivant. '
          + 'Pour un certificat officiel, les examens blancs vous entraînent au format des certifications : voir [préparer un examen d’allemand](/preparer-examen-allemand).',
      ],
    },
  ],
  faq: [
    {
      question: 'Que veulent dire A1, A2, B1 et B2 ?',
      answer: 'Ce sont les niveaux du Cadre européen commun de référence pour les langues (CECRL), qui en compte six, du A1 au C2. '
        + 'A1 et A2 correspondent à un utilisateur élémentaire, B1 et B2 à un utilisateur indépendant. LinguaKlar couvre les niveaux A1 à B2.',
    },
    {
      question: 'Combien de temps faut-il pour passer d’un niveau à l’autre ?',
      answer: 'Cela dépend de votre point de départ et de votre régularité. Vous fixez une date cible et vos jours d’étude : '
        + 'le planning répartit les séances jusqu’à cette date et se réorganise si vous en manquez une.',
    },
    {
      question: 'Quel niveau d’allemand faut-il pour travailler ou étudier en Allemagne ?',
      answer: 'Cela dépend de l’employeur, de l’établissement ou de la démarche. Le B1 et le B2 sont souvent demandés ; '
        + 'beaucoup d’universités demandent davantage. Vérifiez toujours l’exigence auprès de l’organisme concerné.',
    },
    {
      question: 'Et après le niveau B2 ?',
      answer: 'LinguaKlar ne propose pas encore les niveaux C1 et C2 : votre parcours vous mène jusqu’au B2.',
    },
  ],
  guides: ['niveaux-a1-a-b2', 'quinze-minutes-par-jour', 'genre-des-noms'],
};

const examPath = '/preparer-examen-allemand';

const examPage: LandingPage = {
  head: {
    path: examPath,
    title: 'Préparer un examen d’allemand : Goethe, telc, ÖSD · LinguaKlar',
    description: 'Préparez un examen d’allemand du A1 au B2 : examens blancs originaux au format des certifications connues, objectif et date de session.',
    updated,
    breadcrumbs: crumbs(examPath, 'Préparer un examen d’allemand'),
  },
  eyebrow: 'Examens et certificats',
  title: 'Préparer un examen d’allemand, du A1 au B2',
  intro: 'Vous visez un certificat d’allemand ? LinguaKlar vous entraîne avec des examens blancs écrits pour la plateforme, au format '
    + 'des certifications connues, et règle votre parcours sur la date de votre session.',
  notice: affiliation,
  sections: [
    {
      id: 'certificats',
      title: 'Les certifications d’allemand les plus connues',
      paragraphs: [
        'Plusieurs organismes délivrent des certificats d’allemand reconnus, du niveau A1 au niveau C2. Chacun a son format, ses épreuves et ses sessions ; '
          + 'le tableau ci-dessous indique, pour chaque niveau proposé par LinguaKlar, les examens de même niveau.',
        'Le TestDaF couvre plusieurs niveaux et sert surtout à l’entrée dans les universités allemandes, qui demandent souvent un résultat '
          + 'proche du C1 : le parcours LinguaKlar vous mène jusqu’au B2, une base solide pour le préparer ensuite.',
      ],
      table: {
        caption: 'Examens de même niveau (équivalence indicative)',
        head: ['Niveau', 'Examens'],
        rows: [
          ['A1', 'Goethe-Zertifikat A1: Start Deutsch 1, telc Deutsch A1, ÖSD Zertifikat A1'],
          ['A2', 'Goethe-Zertifikat A2, telc Deutsch A2, ÖSD Zertifikat A2'],
          ['B1', 'Goethe-Zertifikat B1, telc Deutsch B1, ÖSD Zertifikat B1'],
          ['B2', 'Goethe-Zertifikat B2, telc Deutsch B2, ÖSD Zertifikat B2, TestDaF (couvre plusieurs niveaux)'],
        ],
      },
    },
    {
      id: 'examens-blancs',
      title: 'Des examens blancs au format des certifications',
      paragraphs: [
        'Dans l’espace exercices, des examens blancs du A1 au B2 reprennent la structure des grandes certifications : compréhension écrite, '
          + 'compréhension orale, expression écrite et expression orale, avec des durées et un barème indicatifs.',
        'Tous les sujets sont des sujets originaux de LinguaKlar : aucun sujet officiel n’est repris. Les questions sont corrigées tout de suite, '
          + 'et votre professeur peut relire vos productions écrites et orales.',
      ],
    },
    {
      id: 'objectif',
      title: 'Un parcours réglé sur la date de votre examen',
      paragraphs: [
        'Choisissez l’objectif « obtenir un certificat » : vous indiquez l’examen visé et, si vous la connaissez, la date de votre session. '
          + 'Le parcours mène au niveau de l’examen, et l’accueil vous rappelle votre objectif et votre prochain examen blanc.',
      ],
    },
    {
      id: 'conseils',
      title: 'Nos conseils pour réussir un examen d’allemand',
      paragraphs: [
        'Un examen se prépare comme une course : avec un plan, de la régularité et quelques essais dans les conditions réelles.',
      ],
      list: [
        'Passez au moins un examen blanc complet en respectant les durées, pour apprendre à gérer votre temps',
        'Travaillez les quatre compétences, y compris celles qui vous coûtent le plus',
        'Entraînez l’oral à voix haute, pas seulement dans votre tête',
        'Révisez le vocabulaire avec ses articles et ses pluriels, par petites doses quotidiennes',
        'Gardez quelques minutes pour vous relire à l’écrit : accords, terminaisons, place du verbe',
      ],
      guides: ['subordonnees-weil-dass-wenn-ob', 'konjunktiv-2', 'accusatif-et-datif'],
    },
  ],
  faq: [
    {
      question: 'LinguaKlar délivre-t-il un certificat d’allemand ?',
      answer: 'Non. Seuls les organismes certificateurs délivrent leurs certificats. LinguaKlar vous prépare à leurs examens, '
        + 'sans affiliation avec eux.',
    },
    {
      question: 'Les sujets des examens blancs sont-ils des sujets officiels ?',
      answer: 'Non. Ce sont des sujets originaux écrits pour LinguaKlar, au format des certifications connues ; aucun sujet officiel n’est repris.',
    },
    {
      question: 'Quel examen choisir : Goethe-Zertifikat, telc ou ÖSD ?',
      answer: 'Choisissez d’abord l’examen demandé par votre employeur, votre établissement ou votre démarche, puis regardez les dates '
        + 'et les lieux des sessions près de chez vous. En cas de doute, renseignez-vous auprès de l’organisme qui exige le certificat.',
    },
    {
      question: 'Peut-on préparer le TestDaF avec LinguaKlar ?',
      answer: 'En partie : le TestDaF est souvent exigé à un résultat proche du C1, alors que le parcours LinguaKlar s’arrête au B2. '
        + 'Il vous donne une base solide avant une préparation spécifique.',
    },
  ],
  guides: ['niveaux-a1-a-b2', 'subordonnees-weil-dass-wenn-ob', 'konjunktiv-2'],
};

export const landingPages: LandingPage[] = [teacherPage, beginnerPage, levelsPage, examPage];

const byPath = new Map<string, LandingPage>(landingPages.map((page) => [page.head.path, page]));
export const landingByPath = (path: string) => byPath.get(path);

/** Tête complète d'une page de destination : questions fréquentes reprises dans les données structurées. */
const heads = new Map<string, PageHead>(landingPages.map((page) => [page.head.path, {
  ...page.head,
  data: [...(page.head.data ?? []), faqData(page.head.path, page.faq.map(({ question, answer }) => ({ question, answer: plainText(answer) })))],
}]));
export const landingHeadOf = (page: LandingPage): PageHead => heads.get(page.head.path)!;
export const landingHeads = () => landingPages.map(landingHeadOf);
