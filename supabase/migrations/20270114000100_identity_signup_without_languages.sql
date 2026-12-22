-- EVO-149 (22/12/2026) : inscription sans question en double. La langue apprise (élève), les langues enseignées et la
-- présentation (professeur) ne sont plus demandées à l'inscription mais une seule fois, à la construction du profil
-- (accueil de l'élève, questionnaire du professeur). Une demande d'inscription peut donc n'avoir aucune langue.
-- Les anciennes demandes gardent leurs langues et leur présentation (aucune donnée touchée) ; les règles qui restent :
-- un professeur n'a pas de langue apprise, un élève n'a pas de langues enseignées, cinq langues enseignées au plus.
-- Aucune table nouvelle, aucun droit nouveau.

do $$
declare
    item record;
begin
    -- Contrôles d'origine (20261210000100), sans nom explicite : retrouvés par leur définition.
    for item in
        select conname, pg_get_constraintdef(oid) as definition
        from pg_constraint
        where conrelid = 'identity.signup_requests'::regclass and contype = 'c'
    loop
        if item.definition like '%language_id IS NOT NULL%'
                or (item.definition like '%cardinality(languages)%' and item.definition like '%>= 1%') then
            execute format('alter table identity.signup_requests drop constraint %I', item.conname);
        end if;
    end loop;
end
$$;

alter table identity.signup_requests drop constraint if exists signup_requests_learner_language_check;
alter table identity.signup_requests add constraint signup_requests_learner_language_check
    check (role = 'learner' or language_id is null);
alter table identity.signup_requests drop constraint if exists signup_requests_taught_languages_check;
alter table identity.signup_requests add constraint signup_requests_taught_languages_check
    check (cardinality(languages) <= 5);

-- Compte ouvert en attendant la validation de l'équipe (accès immédiat) : la personne reçoit aussi le signal « signups »
-- de sa propre demande (validation, refus), pour que son bandeau « compte à valider » disparaisse sans recharger.
-- L'administration le reçoit comme avant ; le signal ne porte aucune donnée. Sans Realtime (base de test), rien ne change.
do $$
begin
    if to_regprocedure('lingua_realtime.watch(regclass, text, text[], text[])') is not null then
        perform lingua_realtime.watch('identity.signup_requests', 'changed',
            array['signups', 'admins', 'select array_agg(distinct user_id) from changed where user_id is not null']);
    end if;
end
$$;
