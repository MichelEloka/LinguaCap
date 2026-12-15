-- EVO-080 · Temps réel partout. Complète EVO-065 pour que tout écran qui affiche une donnée se relise quand elle change,
-- sans rechargement de page.
--
-- Nouveaux genres de signal (contrat 1.28.0) :
-- - cards : cartes à réviser, réglages des cartes et mots enregistrés de l'élève (élève, équipe, administration) ;
-- - results : résultats sans événement métier (quiz, enregistrements oraux et leur relecture, épreuves d'entraînement,
--   tests de placement, examens blancs, réglage d'auto-évaluation), avec l'élève concerné ;
-- - catalogue : publication des cours, films, langues et niveaux (tout compte actif) ; médiathèque (équipe du catalogue) ;
-- - resources : ressources d'un professeur (le professeur, l'administration).
-- Genres existants élargis :
-- - accounts : profil (nom, photo, rôle, statut, langue…), droits et permissions d'un compte, à lui-même, à
--   l'administration et à ses contacts (élève ↔ professeur, correcteur, suiveurs). Le seul passage de last_seen_at
--   (chaque ouverture) ne signale rien ;
-- - directory : fiches des professeurs et avis publiés, à tout compte actif (l'annuaire est ouvert à tous) ;
-- - reports : aussi à l'équipe du catalogue (permission catalogue), qui traite la file des signalements ;
-- - messages : l'administration reçoit aussi les fils professeur, correcteur et suiveur, qu'elle lit en consultation ;
-- - learner : les suiveurs changés (identity.follower_links) le signalent aussi à l'équipe de l'élève.
-- Aucune table nouvelle, aucun droit nouveau (fonctions du schéma lingua_realtime, déjà fermé au public).

-- Équipe du catalogue : administration et comptes ayant la permission catalogue.
create function lingua_realtime.catalogue_staff() returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select array(
        select p.id from tracking.people p where p.role = 'admin'
        union select x.profile_id from identity.permissions x
              join identity.profiles a on a.id = x.profile_id and a.status = 'active'
              where x.permission = 'catalogue'
    )
$$;

-- Tout compte actif (publication du catalogue, annuaire).
create function lingua_realtime.everyone() returns uuid[]
    language sql
    stable
    security definer
    set search_path = ''
as $$
    select coalesce(array_agg(p.id), '{}') from identity.profiles p where p.status = 'active'
$$;

-- Déclencheur générique (EVO-065), publics ajoutés :
-- - everyone : tout compte actif, si la requête rend au moins un identifiant (sinon rien n'a vraiment changé) ;
-- - catalogue : équipe du catalogue et comptes désignés ;
-- - contacts : chaque compte désigné, ses contacts et l'administration (presence_audience, EVO-081).
create or replace function lingua_realtime.changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    ids uuid[];
    id uuid;
begin
    execute tg_argv[2] into ids;
    if tg_argv[1] = 'users' then
        perform lingua_realtime.publish(ids, tg_argv[0]);
    elsif tg_argv[1] = 'admins' then
        perform lingua_realtime.publish(lingua_realtime.admins() || coalesce(ids, '{}'), tg_argv[0]);
    elsif tg_argv[1] = 'everyone' then
        if cardinality(coalesce(ids, '{}')) > 0 then
            perform lingua_realtime.publish(lingua_realtime.everyone(), tg_argv[0]);
        end if;
    elsif tg_argv[1] = 'catalogue' then
        perform lingua_realtime.publish(lingua_realtime.catalogue_staff() || coalesce(ids, '{}'), tg_argv[0]);
    elsif tg_argv[1] = 'contacts' then
        foreach id in array coalesce(ids, '{}') loop
            perform lingua_realtime.publish(array[id] || lingua_realtime.presence_audience(id), tg_argv[0]);
        end loop;
    else
        foreach id in array coalesce(ids, '{}') loop
            perform lingua_realtime.publish(lingua_realtime.audience(id, tg_argv[1] = 'family'), tg_argv[0], id);
        end loop;
    end if;
    return null;
exception when others then
    return null;
end;
$$;

-- Messagerie : l'administration reçoit aussi les fils qu'elle consulte (professeur, correcteur, suiveur).
create or replace function lingua_realtime.thread_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
    other uuid[];
begin
    for item in execute tg_argv[0] loop
        other := case item.channel
            when 'teacher' then array(select c.teacher_id from tracking.learner_contacts c where c.learner_id = item.learner_id)
            when 'reviewer' then array(select c.reviewer_id from tracking.learner_contacts c where c.learner_id = item.learner_id)
            when 'follower' then array[item.follower_id]
            else '{}'::uuid[] end;
        perform lingua_realtime.publish(array[item.learner_id, item.actor_id] || other || lingua_realtime.admins(),
            'messages', item.learner_id);
    end loop;
    return null;
exception when others then
    return null;
end;
$$;

-- Fiche d'un professeur : son compte et l'administration (accounts), et l'annuaire de tous (directory).
create function lingua_realtime.teacher_profile_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    ids uuid[];
begin
    execute 'select array_agg(distinct profile_id) from changed' into ids;
    perform lingua_realtime.publish(lingua_realtime.admins() || coalesce(ids, '{}'), 'accounts');
    perform lingua_realtime.publish(lingua_realtime.everyone(), 'directory');
    return null;
exception when others then
    return null;
end;
$$;

revoke all on all functions in schema lingua_realtime from public, anon, authenticated;

-- Cartes et mots enregistrés.
select lingua_realtime.watch('learning.review_cards', 'changed',
    array['cards', 'team', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.card_settings', 'changed',
    array['cards', 'team', 'select array_agg(distinct learner_id) from changed']);
select lingua_realtime.watch('learning.learner_words', 'changed',
    array['cards', 'team', 'select array_agg(distinct learner_id) from changed']);

-- Résultats sans événement métier : un signal à chaque résultat, jamais à chaque sauvegarde de réponse en cours.
select lingua_realtime.watch('assessment.quiz_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct learner_id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('assessment.speech_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct learner_id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('assessment.speech_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct c.learner_id) from changed c join previous b on b.id = c.id
      where (c.review_status, c.reviewer_id, c.comment, c.production_id) is distinct from
            (b.review_status, b.reviewer_id, b.comment, b.production_id)'], array['update']);
select lingua_realtime.watch('assessment.practice_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct learner_id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('assessment.practice_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct c.learner_id) from changed c join previous b on b.id = c.id
      where (c.status, c.percent) is distinct from (b.status, b.percent)'], array['update']);
select lingua_realtime.watch('assessment.placement_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct learner_id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('assessment.placement_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct c.learner_id) from changed c join previous b on b.id = c.id
      where (c.status, c.current_tier, c.placed_level) is distinct from (b.status, b.current_tier, b.placed_level)'],
    array['update']);
select lingua_realtime.watch('assessment.mock_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct learner_id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('assessment.mock_attempts', 'changed',
    array['results', 'family', 'select array_agg(distinct c.learner_id) from changed c join previous b on b.id = c.id
      where (c.status, c.result, c.grading, c.feedback, c.grader_id, c.self_assessed)
            is distinct from (b.status, b.result, b.grading, b.feedback, b.grader_id, b.self_assessed)'], array['update']);
select lingua_realtime.watch('assessment.practice_grading_settings', 'changed',
    array['results', 'team', 'select array_agg(distinct learner_id) from changed']);

-- Catalogue publié (tout compte actif) ; médiathèque (équipe du catalogue).
select lingua_realtime.watch('catalogue.track_versions', 'changed',
    array['catalogue', 'everyone', 'select array_agg(id) from changed'], array['insert', 'delete']);
select lingua_realtime.watch('catalogue.track_versions', 'changed',
    array['catalogue', 'everyone', 'select array_agg(c.id) from changed c join previous b on b.id = c.id
      where c.status is distinct from b.status'], array['update']);
select lingua_realtime.watch('catalogue.films', 'changed',
    array['catalogue', 'everyone', 'select array_agg(gen_random_uuid()) from changed where status = ''published'''],
    array['insert', 'delete']);
select lingua_realtime.watch('catalogue.films', 'changed',
    array['catalogue', 'everyone', 'select array_agg(gen_random_uuid()) from changed c join previous b on b.id = c.id
      where c.status = ''published'' or b.status = ''published'''], array['update']);
select lingua_realtime.watch('catalogue.languages', 'changed',
    array['catalogue', 'everyone', 'select array_agg(gen_random_uuid()) from changed']);
select lingua_realtime.watch('catalogue.levels', 'changed',
    array['catalogue', 'everyone', 'select array_agg(gen_random_uuid()) from changed']);
select lingua_realtime.watch('media.assets', 'changed',
    array['catalogue', 'catalogue', 'select null::uuid[]']);

-- Ressources des professeurs.
select lingua_realtime.watch('learning.teacher_resources', 'changed',
    array['resources', 'admins', 'select array_agg(distinct owner_id) from changed']);

-- Comptes : profil (hors simple passage), droits, permissions ; fiches et avis de l'annuaire.
select lingua_realtime.watch('identity.profiles', 'changed',
    array['accounts', 'contacts', 'select array_agg(distinct id) from changed'], array['insert']);
select lingua_realtime.watch('identity.profiles', 'changed',
    array['accounts', 'contacts', 'select array_agg(distinct c.id) from changed c join previous b on b.id = c.id
      where (to_jsonb(c) - ''last_seen_at'') is distinct from (to_jsonb(b) - ''last_seen_at'')'], array['update']);
select lingua_realtime.watch('identity.account_rights', 'changed',
    array['accounts', 'admins', 'select array_agg(distinct profile_id) from changed']);
select lingua_realtime.watch('identity.permissions', 'changed',
    array['accounts', 'admins', 'select array_agg(distinct profile_id) from changed']);
select lingua_realtime.watch('identity.teacher_profiles', 'teacher_profile_changed', '{}');
select lingua_realtime.watch('identity.teacher_reviews', 'changed',
    array['directory', 'everyone', 'select array_agg(distinct teacher_id) from changed']);

-- Signalements : l'équipe du catalogue traite aussi la file.
select lingua_realtime.watch('tracking.reports', 'changed',
    array['reports', 'catalogue', 'select array_agg(distinct reporter_id) from changed']);
select lingua_realtime.watch('tracking.report_events', 'changed',
    array['reports', 'catalogue', 'select array_agg(distinct r.reporter_id) from changed e join tracking.reports r on r.id = e.report_id']);

-- Suiveurs : le compte suivi et le suiveur (followers), et l'équipe de l'élève (learner).
create function lingua_realtime.follower_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    item record;
begin
    for item in execute 'select distinct learner_id, follower_id from changed' loop
        perform lingua_realtime.publish(array[item.learner_id, item.follower_id], 'followers', item.learner_id);
        perform lingua_realtime.publish(lingua_realtime.audience(item.learner_id, false), 'learner', item.learner_id);
    end loop;
    return null;
exception when others then
    return null;
end;
$$;
revoke all on function lingua_realtime.follower_changed() from public, anon, authenticated;
select lingua_realtime.watch('identity.follower_links', 'follower_changed', '{}');
