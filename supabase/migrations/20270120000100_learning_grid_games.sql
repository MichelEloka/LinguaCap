-- EVO-159 · Jeux de grille (Apprentissage) : Stadt, Land, Fluss (categories), Conjugaison (conjugation) et Déclinaison
-- (declension). Additif : aucune table ni colonne nouvelle, aucune donnée touchée ; les contraintes du jeu des tables des
-- jeux acceptent en plus les trois jeux, toutes les valeurs déjà permises (20270119000100) restent permises.
--
-- Stadt, Land, Fluss : une lettre, une colonne par thème des cours publiés, un mot par colonne en 120 secondes ; un mot
-- compte s'il est dans les mots des cours de la colonne. Conjugaison et Déclinaison : tableaux à compléter, corrigés case
-- par case par le serveur (formes des cours, règle des verbes faibles réguliers, grammaire fermée écrite dans le code).
-- Les éléments viennent du réservoir des jeux des cours publiés (EVO-157) : rien de nouveau à stocker, les éléments d'une
-- manche restent dans learning.game_rounds.items (jsonb), avec un champ facultatif grid (colonnes, lignes, cases, mots
-- acceptés), jamais servi avec ses réponses avant la correction.
--
-- Mêmes usages que les autres jeux d'une manche : manche seule et records (game_rounds, game_bests), défi en différé à un
-- camarade (challenges), partie en direct (live_matches ; Stadt, Land, Fluss y compte au barème classique), défi
-- LinguaKlar du jour et envois de l'équipe (daily_challenges). Droits : ceux des tables existantes (aucune table nouvelle).

alter table learning.game_rounds drop constraint if exists game_rounds_game_check;
alter table learning.game_rounds add constraint game_rounds_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery', 'quiz',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension'));

alter table learning.game_bests drop constraint if exists game_bests_game_check;
alter table learning.game_bests add constraint game_bests_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension'));

alter table learning.challenges drop constraint if exists challenges_game_check;
alter table learning.challenges add constraint challenges_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension'));

alter table learning.live_matches drop constraint if exists live_matches_game_check;
alter table learning.live_matches add constraint live_matches_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension'));

alter table learning.daily_challenges drop constraint if exists daily_challenges_game_check;
alter table learning.daily_challenges add constraint daily_challenges_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'quiz',
                    'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension'));
