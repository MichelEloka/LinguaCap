// Banque A2 · ressources libres (lot M1, EVO-045) : douze photos Wikimedia Commons placées par thème sur les séries de
// vocabulaire (R1), de lecture (R3) et d'écoute (R4), en support d'illustration de la série (jamais d'une question).
// Fichiers téléchargés par infra/content/fetch-libre.mjs (vignette de 1280 px) dans resource-langue/libre/commons/, hors
// dépôt ; chaque fichier a son entrée dans content/exercices/libre/registre.json (auteur, licence, adresse, empreintes).
// Aucune personne identifiable, aucune marque ni logo lisible (portraits encadrés et voitures exclus par recadrage).
// Choix vérifiés contre les scripts et les questions : la photo ne contredit pas le document et ne donne aucune réponse
// (la salle de classe ancienne illustre le vocabulaire de l'école, pas l'émission dont une question porte sur l'exposition
// « histoire de l'école »), et la légende évite les mots demandés par les questions. Recadrage [x, y, largeur, hauteur] en
// fractions de l'image ; gabarits par défaut. Texte alternatif en français, légende courte en allemand.
// La plage a2-x-lect-13 et suivantes, réservée à M1 par R3, n'est pas utilisée : les textes adaptés vont au B1 et au B2.

/** Photo Commons : média image du module et son support d'illustration dans une série. */
const photo = (module, activity, { file, title, alt, caption, crop, credit, license, page }) => ({
  module,
  media: {
    key: `${activity}-foto`, kind: 'image', title, alt,
    photo: { file: `libre/commons/${file}`, ...(crop ? { crop } : {}) },
    credit: `${credit}, Wikimedia Commons`, license, sourceUrl: `https://commons.wikimedia.org/wiki/File:${page}`,
  },
  placement: { activity, usage: 'illustration', caption },
});

export default [
  // ── Vocabulaire (R1) ─────────────────────────────────────────────────────────────────────────────────────────────
  photo('a2-x-voc', 'a2-x-voc-08', {
    file: 'a2-werkzeugkasten.jpg', title: 'Une caisse à outils ouverte',
    alt: 'Une caisse à outils métallique bleue ouverte en escalier : clés plates, marteau, niveau à bulle jaune, ruban adhésif, posée sur une table dehors.',
    caption: 'Werkzeug für kleine Reparaturen',
    credit: 'Rieul Techer', license: 'CC BY-SA 4.0', page: 'Caisse_à_outils_avec_petit_outillage.JPG' }),
  photo('a2-x-voc', 'a2-x-voc-14', {
    file: 'a2-klassenzimmer.jpg', title: 'Une salle de classe d’autrefois',
    alt: 'Une salle de classe ancienne dans un musée : rangées de bancs d’écolier en bois, une vitrine de matériel scolaire et des murs blancs.',
    caption: 'Ein Klassenzimmer von früher',
    credit: 'Andreas Praefcke', license: 'Domaine public', page: 'Klassenzimmer_2_Museum_Senftenberg.jpg' }),
  photo('a2-x-voc', 'a2-x-voc-15', {
    file: 'a2-wegweiser.jpg', title: 'Un panneau indicateur en ville',
    alt: 'Un poteau avec une quinzaine de panneaux bruns et blancs vers la gare, la mairie, le parc, la vieille ville et d’autres lieux, avec leurs distances en mètres.',
    caption: 'Wegweiser in einer kleinen Stadt',
    credit: 'Florian Decker', license: 'CC BY-SA 3.0', page: 'Wegweiser_St._Wendel.JPG' }),

  // ── Lecture (R3) : séries sans document illustré ─────────────────────────────────────────────────────────────────
  photo('a2-x-lect', 'a2-x-lect-01', {
    file: 'a2-ruegen.jpg', title: 'Les falaises de craie de Rügen',
    alt: 'Vue d’en haut sur une côte de falaises blanches de craie couvertes de forêt, avec une étroite plage de galets et la mer calme, en automne.',
    caption: 'Die Kreideküste auf Rügen',
    credit: 'Chpagenkopf', license: 'CC BY-SA 3.0', page: 'Kreideküste_Rügen_15.jpg' }),
  photo('a2-x-lect', 'a2-x-lect-07', {
    file: 'a2-fahrradstaender.jpg', title: 'Des vélos garés en ville',
    alt: 'Un passage pavé le long d’un bâtiment en pierre et en briques : quelques vélos garés contre le mur et une rangée d’arceaux à vélos vides.',
    caption: 'Fahrradständer in der Stadt', crop: [0, 0.25, 0.56, 0.6],
    credit: 'Catatine', license: 'CC BY-SA 4.0', page: 'HAL-Unibibliothek_AugustBebel50_Fahrräder.JPG' }),
  photo('a2-x-lect', 'a2-x-lect-12', {
    file: 'a2-jacken.jpg', title: 'Un portant de vestes',
    alt: 'Un portant à roulettes chargé de vestes et de manteaux d’hiver de plusieurs couleurs : noir, gris, beige, rouge, vert.',
    caption: 'Jacken in vielen Farben', crop: [0, 0.24, 1, 0.5],
    credit: 'BrillLyle', license: 'CC BY-SA 4.0', page: 'WikiDay_2015_-_Coat_Rack.jpg' }),

  // ── Écoute (R4) ──────────────────────────────────────────────────────────────────────────────────────────────────
  photo('a2-x-ecout', 'a2-x-ecout-01', {
    file: 'a2-zugfenster.jpg', title: 'Vue depuis la fenêtre d’un train',
    alt: 'Depuis un siège de train bleu, la fenêtre montre des arbres flous qui défilent sous un ciel gris d’hiver.',
    caption: 'Unterwegs mit dem Zug',
    credit: 'Usamah Khan (Unsplash)', license: 'CC0', page: 'Flickering_trees_outside_a_train_window_(Unsplash).jpg' }),
  photo('a2-x-ecout', 'a2-x-ecout-05', {
    file: 'a2-thermostat.jpg', title: 'Un robinet thermostatique',
    alt: 'Gros plan sur la tête thermostatique blanche d’un radiateur, avec ses graduations de 2 à 5 et les températures indiquées.',
    caption: 'Ein Thermostat am Heizkörper',
    credit: 'T.Voekler', license: 'CC BY-SA 3.0', page: 'Thermostatic_Radiator_Valve.jpg' }),
  photo('a2-x-ecout', 'a2-x-ecout-06', {
    file: 'a2-buero.jpg', title: 'Une salle de réunion claire',
    alt: 'Une salle de réunion lumineuse et vide : une longue table blanche, des chaises noires, trois grandes fenêtres et un meuble bas blanc.',
    caption: 'Ein heller Raum mit großen Fenstern',
    credit: 'Breather (Unsplash)', license: 'CC0', page: 'Minimalist_meeting_room_(Unsplash).jpg' }),
  photo('a2-x-ecout', 'a2-x-ecout-08', {
    file: 'a2-eheringe.jpg', title: 'Deux alliances',
    alt: 'Deux alliances en or posées l’une contre l’autre sur une table en bois clair, devant des lumières bleues floues.',
    caption: 'Zwei Eheringe',
    credit: 'Johannes Munz', license: 'CC BY-SA 4.0', page: 'Eheringe.jpg' }),
  photo('a2-x-ecout', 'a2-x-ecout-09', {
    file: 'a2-rotkehlchen.jpg', title: 'Un rouge-gorge sur une branche',
    alt: 'Un rouge-gorge à la poitrine orange posé sur une branche nue, près d’un tronc d’arbre, sous un ciel bleu.',
    caption: 'Ein Rotkehlchen auf einem Ast',
    credit: 'Romzig', license: 'CC0', page: 'Rotkehlchen_(April_2025)_1.jpg' }),
  photo('a2-x-ecout', 'a2-x-ecout-11', {
    file: 'a2-berliner-mauer.jpg', title: 'Sur l’ancien tracé du Mur de Berlin',
    alt: 'Au lever du soleil, dans la brume, une grande pelouse avec quelques stèles d’information sombres, une chapelle ronde et des immeubles au fond.',
    caption: 'Hier stand früher die Mauer.',
    credit: 'Ansgar Koreng', license: 'CC BY-SA 4.0', page: 'Gedenkstätte_Berliner_Mauer,_170514,_ako.jpg' }),
];
