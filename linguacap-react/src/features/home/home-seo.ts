/**
 * Référencement de la vitrine (EVO-107) : titre, description et questions fréquentes de l'accueil, écrits pour les
 * recherches « apprendre l'allemand en ligne », « cours d'allemand en ligne » et « LinguaKarl ». Les questions sont
 * affichées telles quelles sur la page et reprises dans les données structurées (FAQPage).
 */
import { faqData, type Faq, type PageHead } from '../../seo/site';

export const homeFaq: Faq[] = [
  {
    question: 'Peut-on vraiment apprendre l’allemand en ligne ?',
    answer: 'Oui, à condition de pratiquer régulièrement. LinguaKarl répartit leçons, écoutes et exercices sur vos jours d’étude, '
      + 'corrige chaque réponse tout de suite et vous fait parler au micro : vous progressez séance après séance, à votre rythme.',
  },
  {
    question: 'Faut-il déjà connaître l’allemand pour commencer ?',
    answer: 'Non. Si vous n’avez jamais appris l’allemand, déclarez-vous débutant : votre parcours commence au début du niveau A1, '
      + 'avec l’alphabet et les sons. Sinon, un test de niveau vous place au bon endroit, jusqu’au niveau B2.',
  },
  {
    question: 'Combien de temps faut-il y consacrer ?',
    answer: 'Vous choisissez votre niveau visé, votre date cible et vos jours d’étude : le planning se construit à partir de ces choix. '
      + 'Une séance tient en quelques minutes ; mieux vaut un peu chaque jour qu’une longue séance de temps en temps.',
  },
  {
    question: 'Peut-on être suivi par un professeur d’allemand ?',
    answer: 'Oui. Choisissez un professeur dans l’annuaire et envoyez-lui une demande : il suit vos résultats, corrige vos évaluations, '
      + 'adapte vos séances et répond à vos messages. Vous pouvez aussi avancer seul.',
  },
  {
    question: 'LinguaKarl prépare-t-il aux examens d’allemand ?',
    answer: 'Oui : des examens blancs originaux, au format des certifications connues (Goethe-Zertifikat, telc, ÖSD), vous entraînent '
      + 'du A1 au B2. LinguaKarl n’est affilié à aucun organisme certificateur et ne délivre pas ces certificats.',
  },
];

export const homeHead: PageHead = {
  path: '/',
  title: 'LinguaKarl · Apprendre l’allemand en ligne, du A1 au B2',
  description: 'Cours d’allemand en ligne pour francophones : test de niveau, parcours sur mesure du A1 au B2, voix natives, exercices corrigés et professeur.',
  updated: '2026-12-16',
  data: [faqData('/', homeFaq)],
};
