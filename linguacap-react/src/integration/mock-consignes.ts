/**
 * Consignes en allemand du simulateur (EVO-128), comme les sert le Catalogue après l’import : prompt/promptDe,
 * title/titleDe, hint/hintDe, description/descriptionDe (paragraphe de tête). Les versions allemandes sont celles du
 * dictionnaire content/i18n/consignes-de (extrait limité aux textes du simulateur) ; un énoncé marqué « allemand [fr]
 * français » (niveaux B) est séparé comme le fait l’import.
 */

/** Extrait de content/i18n/consignes-de : texte français exact → allemand. */
const GERMAN: Record<string, string> = {
  "Quel est le pluriel de « das Buch » ?": "Wie heißt „das Buch“ im Plural?",
  "Quelle phrase est correcte ?": "Welcher Satz ist richtig?",
  "Associez chaque mot à sa traduction.": "Ordnen Sie jedem Wort seine Übersetzung zu.",
  "tout près": "ganz nah",
  "Écouter et répéter : saluer et dire comment ça va (voix natives)": "Hören und nachsprechen: begrüßen und sagen, wie es geht (Originalaufnahmen)",
  "Écouter : Woher kommen Sie ? Pays et drapeaux": "Hören: Woher kommen Sie? Länder und Flaggen",
  "Comment demande-t-on à une personne adulte qu’on ne connaît pas d’où elle vient ?": "Sie kennen eine erwachsene Person nicht. Wie fragen Sie nach ihrer Herkunft?",
  "Voici le drapeau des États-Unis (die USA). Quelle phrase entend-on dans l’enregistrement ?": "Das ist die Flagge der Vereinigten Staaten (die USA). Welchen Satz hört man in der Aufnahme?",
  "Welches Land ist das? Le nom de ce pays est dans l’enregistrement.": "Welches Land ist das? Sie hören den Namen in der Aufnahme.",
  "Lesquels de ces pays entend-on avec l’article « die » ?": "Welche Länder hört man mit „die“ als Artikel?",
  "Quel autre nom entend-on juste après « die Niederlande » ?": "Nach „die Niederlande“ hört man direkt einen anderen Namen. Welchen?",
  "Sur cette carte météo, les villes portent leur nom allemand. Anna, du dialogue, vient de Milan, dans le nord de l’Italie. Comment dit-on « Milan » en allemand ?": "Auf dieser Wetterkarte stehen die Städte mit ihrem deutschen Namen. Anna aus dem Dialog kommt aus „Milan“ in Norditalien. Wie heißt „Milan“ auf Deutsch?",
  "Aussprache : l’alphabet et cinq lettres pièges": "Aussprache: das Alphabet und fünf schwierige Buchstaben",
  "Lire : trois participants se présentent": "Lesen: drei Teilnehmer stellen sich vor",
  "Écouter : faire connaissance à l’université": "Hören: sich an der Universität kennenlernen",
  "S’entraîner : heißen, kommen, sein": "Üben: heißen, kommen, sein",
  "À la banque, vous saluez l’employé que vous ne connaissez pas. Que dites-vous ?": "In der Bank begrüßen Sie einen Angestellten. Sie kennen ihn nicht. Was sagen Sie?",
  "Associez chaque question à la réponse qui convient.": "Ordnen Sie jeder Frage die passende Antwort zu.",
  "Mission : se présenter au groupe": "Mission: sich in der Gruppe vorstellen",
  "Lire : un formulaire et un e-mail": "Lesen: ein Formular und eine E-Mail",
  "Écouter : numéros, âge, e-mail et prix": "Hören: Nummern, Alter, E-Mail und Preise",
  "Lire : euros ou francs ? Payer en voyage": "Lesen: Euro oder Franken? Bezahlen auf Reisen",
  "Écouter : une enquête sur l’argent": "Hören: eine Umfrage über Geld",
  "Lire : couleurs, argent et températures en photos": "Lesen: Farben, Geld und Temperaturen auf Fotos",
  "Écoutez et écrivez la phrase.": "Hören Sie den Satz und schreiben Sie ihn.",
  "Lire : la semaine de Chloé à Vienne": "Lesen: Chloés Woche in Wien",
  "Écouter : cinq scènes à l’université": "Hören: fünf Szenen an der Universität",
  "Lire : étudier en Allemagne, ça coûte cher ?": "Lesen: Studieren in Deutschland – ist das teuer?",
  "Écouter : un sondage sur Internet à l’université": "Hören: eine Umfrage über das Internet an der Universität",
  "Écouter : les mots du temps (voix native)": "Hören: Wörter für die Zeit (Originalaufnahme)",
  "Écouter : trois moments de la journée": "Hören: drei Momente am Tag",
  "Lire : le dimanche en Allemagne": "Lesen: der Sonntag in Deutschland",
  "Mission : déplacer un rendez-vous": "Mission: einen Termin verschieben",
  "Écouter et répéter : le petit-déjeuner et le déjeuner (voix authentiques)": "Hören und nachsprechen: Frühstück und Mittagessen (Originalaufnahmen)",
  "Écouter : les fruits au marché, singulier et pluriel": "Hören: Obst auf dem Markt – Singular und Plural",
  "Lire : la carte d’un café": "Lesen: die Speisekarte eines Cafés",
  "Écouter : à la boulangerie, à la maison, au restaurant": "Hören: in der Bäckerei, zu Hause, im Restaurant",
  "Écouter : à l’Imbiss": "Hören: am Imbiss",
  "Écouter et répéter : loisirs et opinions (voix authentiques)": "Hören und nachsprechen: Freizeit und Meinungen (Originalaufnahmen)",
  "Écouter : on va au stade ?": "Hören: Gehen wir ins Stadion?",
  "Écouter et regarder : quel sport est-ce ?": "Hören und sehen: Welcher Sport ist das?",
  "Écouter : « Was ist Heimat für Sie? »": "Hören: „Was ist Heimat für Sie?“",
  "Écouter et répéter : la famille et les fêtes (voix natives)": "Hören und nachsprechen: Familie und Feste (Originalaufnahmen)",
  "Photos : familles et fêtes en Allemagne": "Fotos: Familien und Feste in Deutschland",
  "Lire : une année de fêtes en famille": "Lesen: ein Jahr mit Familienfesten",
  "Écouter : anniversaires, photos et fêtes": "Hören: Geburtstage, Fotos und Feste",
  "Remettez les mots dans l’ordre.": "Ordnen Sie die Wörter.",
  "Écouter et répéter : demander et indiquer le chemin (voix natives)": "Hören und nachsprechen: nach dem Weg fragen und den Weg erklären (Originalaufnahmen)",
  "Écouter : trois scènes en ville": "Hören: drei Szenen in der Stadt",
  "Lire : le blog de Yanis à Paderborn": "Lesen: der Blog von Yanis in Paderborn",
  "Écouter : un week-end à Hambourg": "Hören: ein Wochenende in Hamburg",
  "Associez chaque indication à sa traduction.": "Ordnen Sie jeder Wegbeschreibung ihre Übersetzung zu.",
  "Écoutez l’enregistrement authentique (voix native, manuel Deutsch im Blick) : deux questions pour demander l’origine, puis une liste de pays. Répondez ensuite aux questions ; certaines s’appuient sur une photo. Vous pouvez réécouter autant de fois que nécessaire ; la transcription s’affichera après votre réponse.": "Hören Sie die Originalaufnahme (muttersprachliche Stimme, Lehrbuch Deutsch im Blick): zwei Fragen nach der Herkunft, dann eine Liste mit Ländern. Beantworten Sie danach die Fragen. Zu einigen Fragen gibt es ein Foto. Sie können die Aufnahme so oft wie nötig hören. Die Transkription erscheint nach Ihrer Antwort.",
  "Écouter et répéter : en voyage, avec des voix natives": "Hören und nachsprechen: unterwegs, mit Originalaufnahmen",
  "Prononciation : b, d, g en fin de mot (Auslautverhärtung)": "Aussprache: b, d, g am Wortende (Auslautverhärtung)",
  "Prononciation : z, pf, sch, ch… et les cousins anglais": "Aussprache: z, pf, sch, ch… und die englischen Verwandten",
  "Écouter et répéter : les pièces au pluriel et les lieux de vie (voix natives)": "Hören und nachsprechen: Zimmer im Plural und Wohnorte (Originalaufnahmen)",
  "Écouter et répéter : métiers et vocabulaire de l’emploi (voix natives)": "Hören und nachsprechen: Berufe und Wortschatz zur Arbeit (Originalaufnahmen)",
  "Prononciation : le -er final après une diphtongue (voix natives)": "Aussprache: das -er am Ende nach einem Diphthong (Originalaufnahmen)",
  "Écouter et répéter : clichés, valeurs et traditions (voix natives)": "Hören und nachsprechen: Klischees, Werte und Traditionen (Originalaufnahmen)",
  "Écouter et répéter : demander et indiquer le chemin": "Hören und nachsprechen: nach dem Weg fragen und den Weg beschreiben",
  "Écouter et répéter : les vêtements et leur pluriel": "Hören und nachsprechen: Kleidung und ihr Plural",
  "Répéter à voix haute : se présenter en entretien": "Laut nachsprechen: sich im Vorstellungsgespräch präsentieren",
  "Associez chaque formule à sa traduction.": "Ordnen Sie jedem Ausdruck seine Übersetzung zu.",
  "Associez chaque verbe à sa traduction.": "Ordnen Sie jedem Verb seine Übersetzung zu.",
  "Remettez les mots dans l’ordre pour poser la question.": "Ordnen Sie die Wörter zu einer Frage.",
  "Complétez la question.": "Ergänzen Sie die Frage.",
  "Écoutez, puis répétez à voix haute.": "Hören Sie und sprechen Sie dann laut nach.",
  "Complétez avec la préposition.": "Ergänzen Sie die Präposition.",
  "Au marché": "Auf dem Markt",
  "Saluer et prendre congé": "Begrüßen und sich verabschieden",
  "Nombres, couleurs et coordonnées": "Zahlen, Farben und Kontaktdaten",
  "Les objets de la salle de cours": "Die Dinge im Kursraum",
  "Le corps et la santé": "Körper und Gesundheit",
  "Faire les courses : quantités et prix": "Einkaufen: Mengen und Preise",
  "Voyelles longues et brèves": "Lange und kurze Vokale",
  "Décrire une personne": "Eine Person beschreiben",
};

const MARKER = /(^|\s)\[fr\??\](?=\s|$)/;

/** Consigne courte → champs français et allemand (absent sans version allemande). */
export function germanFields(value: string | null | undefined, known?: string | null): { fr: string; de: string | null } {
  const text = value ?? '';
  if (known) return { fr: text, de: known };
  const match = !text.includes('\n') ? MARKER.exec(text) : null;
  if (match) {
    const at = match.index + match[1].length;
    const de = text.slice(0, at).trim();
    const fr = text.slice(at).replace(/^\[fr\??\]\s*/, '').trim();
    if (de && fr) return { fr, de };
  }
  return { fr: text, de: GERMAN[text] ?? null };
}

/** Énoncé d’une question pour une vue élève : { prompt, promptDe? }. */
export function promptFields(prompt: string, promptDe?: string | null) {
  const { fr, de } = germanFields(prompt, promptDe);
  return de ? { prompt: fr, promptDe: de } : { prompt: fr };
}

/** Version allemande d’un titre ou d’une aide, ou null. */
export const germanText = (value: string | null | undefined) => (value ? GERMAN[value] ?? null : null);

/** Paragraphe de tête d’une description en allemand (descriptionDe), ou null. */
export function germanLead(description: string | null | undefined) {
  if (!description) return null;
  const lead = description.replace(/\r/g, '').split(/\n[ \t]*\n/)[0].trim();
  return GERMAN[lead] ?? null;
}

/**
 * Texte long marqué « allemand [fr] français » dans son premier paragraphe (consigne d'une partie d'examen) : séparé
 * comme le fait l'import, le français gardé dans le texte, l'allemand du paragraphe de tête à part.
 */
export function germanLeadFields(text: string): { fr: string; de: string | null } {
  const paragraphs = text.replace(/\r/g, '').split(/\n[ \t]*\n/);
  const lines = paragraphs[0].split('\n');
  if (!lines.some((line) => MARKER.test(line))) return { fr: text, de: GERMAN[paragraphs[0].trim()] ?? null };
  const german: string[] = [];
  const french: string[] = [];
  let pending: string[] = [];
  for (const line of lines) {
    const match = MARKER.exec(line);
    if (!match) { pending.push(line); continue; }
    const at = match.index + match[1].length;
    const de = line.slice(0, at).trim();
    const fr = line.slice(at).replace(/^\[fr\??\]\s*/, '').trim();
    if (de) { german.push(...pending, de); french.push(...pending, fr); } else { german.push(...pending); french.push(fr); }
    pending = [];
  }
  german.push(...pending);
  french.push(...pending);
  return { fr: [french.join('\n'), ...paragraphs.slice(1)].join('\n\n'), de: german.join('\n') };
}
