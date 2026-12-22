-- EVO-127 · Avis facultatifs. Demande facultative (une note en un geste, commentaire facultatif, « Plus tard », « Ne plus
-- demander pour ceci ») à la fin de chaque module, à la fin d'une séance ou d'un jeu (une fois par jour au plus) et une fois
-- après la première utilisation de chaque fonctionnalité ; jamais deux demandes le même jour. Complète EVO-091 (mêmes
-- tables, mêmes notes, mêmes indicateurs et même alerte de contenu mal noté), sans table nouvelle :
-- - tracking.feedback_prompts : clés des demandes du jour, « session:<jour> » (fin de séance) et « game:<jeu>:<jour> »
--   (fin de jeu) ; « Plus tard » (postponed_until : date de retour) et « Ne plus demander pour ceci » (declined_at) ;
-- - tracking.feedback_states.declined : sujets retirés par « Ne plus demander pour ceci » (session, game:<jeu>, ou la clé
--   d'un contenu, nps), 500 au plus.
-- Additif et compatible avec la version précédente de Suivi pendant le déploiement (contrainte élargie, colonnes
-- facultatives). Sort à l'effacement : inchangé (invitations et état du compte effacés, E) ; export : invitations avec leur
-- report ou leur retrait, sujets retirés. Droits : ceux de 20261221000100 (aussi dans infra/pilot/db-grants.sql).
alter table tracking.feedback_prompts drop constraint if exists feedback_prompts_prompt_key_check;
alter table tracking.feedback_prompts add constraint feedback_prompts_prompt_key_check check (length(prompt_key) <= 100
    and prompt_key ~ ('^((module|course|exercise|exam):[a-z0-9]+(-[a-z0-9]+)*'
        || '|feature:(learner|teacher|follower|admin|common)\.[a-z0-9]+(-[a-z0-9]+)*'
        || '|nps:[0-9]{4}-[0-9]{2}-[0-9]{2}'
        || '|session:[0-9]{4}-[0-9]{2}-[0-9]{2}'
        || '|game:[a-z0-9]+(-[a-z0-9]+)*:[0-9]{4}-[0-9]{2}-[0-9]{2})$'));

alter table tracking.feedback_prompts add column if not exists postponed_until timestamptz;
alter table tracking.feedback_prompts add column if not exists declined_at timestamptz;

alter table tracking.feedback_states add column if not exists declined text[] not null default '{}';
alter table tracking.feedback_states drop constraint if exists feedback_states_declined_check;
alter table tracking.feedback_states add constraint feedback_states_declined_check check (cardinality(declined) <= 500);
