-- EVO-158 · Jeux « Classements » (Apprentissage) : Genre avancé (genders), Pluriels (plurals), Prépositions et cas
-- (cases) et Verbes (verbs). Additif : aucune table ni colonne nouvelle, aucune donnée touchée ; les contraintes du jeu
-- des tables des jeux acceptent en plus les quatre jeux, toutes les valeurs déjà permises restent permises.
--
-- L'élève range chaque élément (un nom, une préposition, un groupe d'une phrase du cours, un verbe) dans la bonne case ;
-- chaque réponse est vérifiée tout de suite par le serveur (comme le quiz d'un défi), avec la forme juste et la règle.
-- Les éléments viennent des cours publiés (réservoir des jeux, EVO-157) : rien de nouveau à stocker, les éléments d'une
-- manche restent dans learning.game_rounds.items (jsonb), avec trois champs facultatifs (kind, context, example).
--
-- Mêmes usages que les autres jeux d'une manche : manche seule et records (game_rounds, game_bests), défi en différé à un
-- camarade (challenges), partie en direct (live_matches), défi LinguaKlar du jour et envois de l'équipe
-- (daily_challenges). Droits : ceux des tables existantes (aucune table nouvelle).

alter table learning.game_rounds drop constraint if exists game_rounds_game_check;
alter table learning.game_rounds add constraint game_rounds_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery', 'quiz',
                    'genders', 'plurals', 'cases', 'verbs'));

alter table learning.game_bests drop constraint if exists game_bests_game_check;
alter table learning.game_bests add constraint game_bests_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'mystery',
                    'genders', 'plurals', 'cases', 'verbs'));

alter table learning.challenges drop constraint if exists challenges_game_check;
alter table learning.challenges add constraint challenges_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence',
                    'genders', 'plurals', 'cases', 'verbs'));

alter table learning.live_matches drop constraint if exists live_matches_game_check;
alter table learning.live_matches add constraint live_matches_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence',
                    'genders', 'plurals', 'cases', 'verbs'));

alter table learning.daily_challenges drop constraint if exists daily_challenges_game_check;
alter table learning.daily_challenges add constraint daily_challenges_game_check
    check (game in ('match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'quiz',
                    'genders', 'plurals', 'cases', 'verbs'));
