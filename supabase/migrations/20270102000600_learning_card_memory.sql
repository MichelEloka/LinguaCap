-- EVO-124 (lot B) · Cartes de LinguaKlar : mémorisation plus intelligente (FSRS-4.5, sans dépendance) et réglages
-- personnels. Additif : les colonnes existantes (ease, interval_days, due_at) restent tenues à jour, aucune échéance ne
-- change. Conversion paresseuse, carte par carte, à sa première lecture ou révision (journal rejoué, sinon estimation
-- depuis la facilité et l'intervalle) ; les nouvelles cartes naissent en FSRS. Retour arrière : réglage
-- lingua.cards.scheduler=sm2 du service (les cartes repartent de ease et interval_days).
-- Sort à l'effacement : E (déjà en place pour ces trois tables). Aucune table nouvelle : droits existants.

-- stability : jours au bout desquels la probabilité de se souvenir tombe à 90 % ; difficulty : 1 (facile) à 10.
alter table learning.review_cards
    add column stability numeric(9,4) check (stability is null or (stability > 0 and stability <= 36500)),
    add column difficulty numeric(5,3) check (difficulty is null or difficulty between 1 and 10),
    add column scheduler text not null default 'sm2' check (scheduler in ('sm2', 'fsrs'));
alter table learning.review_cards add constraint review_cards_memory_check
    check (scheduler = 'sm2' or state in ('new', 'suspended') or (stability is not null and difficulty is not null));

-- Journal : algorithme appliqué, mémoire après la note et probabilité de souvenir au moment de la note.
alter table learning.review_logs
    add column scheduler text check (scheduler in ('sm2', 'fsrs')),
    add column stability_after numeric(9,4) check (stability_after is null or (stability_after > 0 and stability_after <= 36500)),
    add column difficulty_after numeric(5,3) check (difficulty_after is null or difficulty_after between 1 and 10),
    add column retrievability numeric(4,3) check (retrievability is null or retrievability between 0 and 1);

-- Réglages personnels : durée de séance (null : sans limite), ordre des révisions (due : les plus en retard d'abord,
-- random, level : par niveau), place des nouvelles cartes (after, mixed, before) et leur ordre (course, random),
-- exigence de mémorisation (0,80, 0,85, 0,90 ou 0,95), rappel du jour (heure de Paris, 7 h à 21 h), son automatique et
-- exemples. Sans ligne, le service applique les valeurs par défaut.
alter table learning.card_settings
    add column session_minutes integer check (session_minutes is null or session_minutes between 5 and 60),
    add column review_order text not null default 'due' check (review_order in ('due', 'random', 'level')),
    add column new_position text not null default 'after' check (new_position in ('after', 'mixed', 'before')),
    add column new_order text not null default 'course' check (new_order in ('course', 'random')),
    add column retention numeric(3,2) not null default 0.90 check (retention in (0.80, 0.85, 0.90, 0.95)),
    add column reminder_enabled boolean not null default true,
    add column reminder_hour integer not null default 18 check (reminder_hour between 7 and 21),
    add column autoplay_audio boolean not null default true,
    add column show_examples boolean not null default true;
