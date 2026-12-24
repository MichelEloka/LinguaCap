-- EVO-147 · Mot mystère du jour : un mot refusé (absent du lexique LinguaKlar) peut être signalé « ce mot existe » à la
-- fin de la partie, comme dans Stadt, Land, Fluss et les jeux de lettres (EVO-160). Additif : la contrainte du jeu des
-- signalements accepte en plus mystery ; toutes les valeurs déjà permises (20270121000100) restent permises, aucune
-- donnée ne change. Aucune table, aucun droit nouveau (learning.word_reports est déjà dans infra/pilot/db-grants.sql).

alter table learning.word_reports drop constraint if exists word_reports_game_check;
alter table learning.word_reports add constraint word_reports_game_check
    check (game in ('categories', 'letters', 'longest', 'anagrams', 'mystery'));
