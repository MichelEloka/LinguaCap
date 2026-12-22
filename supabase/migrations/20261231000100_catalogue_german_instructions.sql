-- EVO-128 · Consignes des exercices en allemand, traduisibles.
-- Chaque consigne garde son texte français (colonne existante) et reçoit, s'il y en a une, sa version allemande :
-- énoncé d'une question (questions.prompt_de), titre d'une activité (activities.title_de) et paragraphes de tête de la
-- description d'un exercice ou d'une mission (lessons.description_de). Les autres consignes (aide d'un trou, consigne
-- orale ou écrite d'une mission, consigne d'une partie de bilan ou d'examen) sont dans les colonnes jsonb existantes
-- (spec, mission, parts) et n'ont besoin d'aucune colonne.
-- Additif et compatible avec la version précédente du Catalogue pendant le déploiement (colonnes nullables, sans
-- valeur par défaut) : rien n'est réécrit ; une version publiée reçoit l'allemand à la prochaine importation.
-- Les tables existantes gardent leurs droits (infra/pilot/db-grants.sql) : aucune table nouvelle.

alter table catalogue.questions add column if not exists prompt_de text
    check (prompt_de is null or char_length(prompt_de) between 1 and 500);
alter table catalogue.activities add column if not exists title_de text
    check (title_de is null or char_length(title_de) between 1 and 120);
alter table catalogue.lessons add column if not exists description_de text
    check (description_de is null or char_length(description_de) between 1 and 4000);

comment on column catalogue.questions.prompt_de is 'EVO-128 : énoncé en allemand (prompt reste le français), null sans version allemande.';
comment on column catalogue.activities.title_de is 'EVO-128 : titre en allemand, null sans version allemande.';
comment on column catalogue.lessons.description_de is
    'EVO-128 : paragraphes de tête de la description (consigne) en allemand ; ils remplacent les paragraphes de même rang.';
