// Banque A1 · ressources libres (lot M1, EVO-045) : onze photos Wikimedia Commons placées par thème sur les séries de
// vocabulaire (R1), de lecture (R3) et d'écoute (R4), en support d'illustration de la série (jamais d'une question).
// Fichiers téléchargés par infra/content/fetch-libre.mjs (vignette de 1280 px) dans resource-langue/libre/commons/, hors
// dépôt ; chaque fichier a son entrée dans content/exercices/libre/registre.json (auteur, licence, adresse, empreintes).
// Aucune personne identifiable, aucune marque ni logo lisible. Choix vérifiés contre les scripts et les questions : la photo
// ne contredit pas le document et ne donne aucune réponse (pas de piscine sur l'inscription au cours de natation, pas de
// vélo sur le projet de balade à vélo, pas de pommes de terre sur le marché qui n'en a plus…), et la légende évite les
// mots demandés par les questions. Recadrage [x, y, largeur, hauteur] en fractions de l'image ; gabarits par défaut.
// Texte alternatif en français, légende courte en allemand.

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
  photo('a1-x-voc', 'a1-x-voc-03', {
    file: 'a1-buntstifte.jpg', title: 'Des crayons de couleur',
    alt: 'Une rangée de crayons de couleur en bois posés en biais sur un fond noir : rouge, orange, jaune, violet, vert, bleu, marron et noir.',
    caption: 'Buntstifte in vielen Farben',
    credit: 'Dietmar Rabich', license: 'CC BY-SA 4.0', page: 'Buntstifte_--_2021_--_9164.jpg' }),
  photo('a1-x-voc', 'a1-x-voc-06', {
    file: 'a1-wecker.jpg', title: 'Un réveil sur une table',
    alt: 'Un réveil noir à deux cloches posé sur une table de jardin en bois, devant un mur de briques claires, au soleil du matin.',
    caption: 'Der Wecker: Der Tag beginnt.',
    credit: 'Szűcs László (Unsplash)', license: 'CC0', page: 'Alarm_clock_on_a_chair_(Unsplash).jpg' }),
  photo('a1-x-voc', 'a1-x-voc-09', {
    file: 'a1-fruehstueck.jpg', title: 'Un petit déjeuner au café',
    alt: 'Sur un plateau en bois sombre, un croissant nappé de chocolat et un grand verre de café au lait mousseux, avec quelques grains de café.',
    caption: 'Frühstück im Café',
    credit: 'Sofiya Levchenko (Unsplash)', license: 'CC0', page: 'Breakfast_(Unsplash_c07dv6i8P4Q).jpg' }),
  photo('a1-x-voc', 'a1-x-voc-10', {
    file: 'a1-gemuese.jpg', title: 'Fruits et légumes en cagettes',
    alt: 'Des cagettes de légumes et de fruits (courgettes, aubergines, radis, carottes, pommes de terre, tomates, pêches) et une pile de sacs en papier.',
    caption: 'Obst und Gemüse in Kisten',
    credit: 'Cossacks', license: 'CC BY-SA 4.0', page: 'Gemuese-auswahl-quer.jpg' }),
  photo('a1-x-voc', 'a1-x-voc-12', {
    file: 'a1-geburtstagskuchen.jpg', title: 'Un gâteau avec deux bougies',
    alt: 'Un gâteau au chocolat garni de crème, de copeaux de chocolat et de cerises, avec deux bougies roses, sur une assiette rouge et dorée.',
    caption: 'Heute feiern wir!',
    credit: 'Brassluff', license: 'CC0', page: 'Icing_around_Cherry_Topping_on_a_Birthday_Cake_with_Candles.jpg' }),
  photo('a1-x-voc', 'a1-x-voc-14', {
    file: 'a1-strassenbahn.jpg', title: 'Un tramway au coucher du soleil',
    alt: 'Un tramway vert et blanc à côté d’un quai couvert avec des bancs, sous un ciel rose de fin de journée ; un autre tram arrive au loin.',
    caption: 'Die Straßenbahn kommt gleich.',
    credit: 'freestocks.org (Unsplash)', license: 'CC0', page: 'Olsztyn,_Poland_(Unsplash_9nxbSS-lK1o).jpg' }),

  // ── Lecture (R3) : la seule série sans document illustré ─────────────────────────────────────────────────────────
  photo('a1-x-lect', 'a1-x-lect-09', {
    file: 'a1-brot.jpg', title: 'Des pains sur des étagères',
    alt: 'Des pains dorés alignés sur trois étagères d’une vieille armoire en bois à portes vitrées, dans une lumière douce.',
    caption: 'Frisches Brot aus der Bäckerei',
    credit: 'Clark Young (Unsplash)', license: 'CC0', page: 'Loaves_of_Bread_(Unsplash).jpg' }),

  // ── Écoute (R4) ──────────────────────────────────────────────────────────────────────────────────────────────────
  photo('a1-x-ecout', 'a1-x-ecout-01', {
    file: 'a1-seminarraum.jpg', title: 'Une salle de cours vide',
    alt: 'Une salle de cours claire et vide : des tables blanches disposées en U, des chaises marron, un projecteur et un tableau d’affichage au mur.',
    caption: 'Willkommen im Deutschkurs!',
    credit: 'Brücke-Osteuropa', license: 'CC0', page: 'Seminarraum_Saxonia-Bildungsinstitut.JPG' }),
  photo('a1-x-ecout', 'a1-x-ecout-04', {
    file: 'a1-stethoskop.jpg', title: 'Un stéthoscope',
    alt: 'Un stéthoscope noir et argenté posé en boucle sur un fond gris clair.',
    caption: 'In der Arztpraxis',
    credit: 'Jacek Halicki', license: 'CC BY-SA 4.0', page: '2023_Stetoskop.jpg' }),
  photo('a1-x-ecout', 'a1-x-ecout-09', {
    file: 'a1-geschenk.jpg', title: 'Un cadeau emballé',
    alt: 'Un paquet cadeau emballé dans du papier kraft à étoiles bleues, avec une étiquette vierge et une ficelle rouge et blanche, sur une table en bois sombre.',
    caption: 'Alles Gute zum Geburtstag!',
    credit: 'Annie Spratt (Unsplash)', license: 'CC0', page: 'Brown_paper_gift_(Unsplash).jpg' }),
  photo('a1-x-ecout', 'a1-x-ecout-10', {
    file: 'a1-wegweiser.jpg', title: 'Des panneaux indicateurs',
    alt: 'Un poteau avec une plaque de rue « Tiberstraße » et des panneaux indicateurs blancs à flèches rouges pour cyclistes, devant un grand arbre.',
    caption: 'Wegweiser an einer Straßenecke',
    credit: 'Dietmar Rabich', license: 'CC BY-SA 4.0', page: 'Dülmen,_Wegweiser_Borkener_Straße-Tiberstraße_--_2012_--_3600.jpg' }),
];
