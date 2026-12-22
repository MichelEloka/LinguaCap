-- Tests : l'administration voit qui a marqué quoi (EVO-133). Historique des verdicts des testeurs : une ligne par marque
-- (« ça marche », « ne marche pas ») et par changement d'état (« à retester », posé par l'administrateur qui clôt le
-- retour comme corrigé), avec son auteur et sa date. Le verdict courant reste dans tracking.test_results.
-- Effacement d'un compte (TrackingErasure) : ses lignes de testeur effacées, l'auteur d'un « à retester » anonymisé.

create table tracking.test_result_events (
    id uuid primary key default gen_random_uuid(),
    tester_id uuid not null,
    tester_role text not null check (tester_role in ('learner', 'teacher', 'staff', 'admin', 'follower')),
    feature_id text not null
        check (feature_id ~ '^(learner|teacher|follower|admin|common)(\.[a-z0-9]+(-[a-z0-9]+)*){2}$'
            and length(feature_id) <= 120),
    verdict text not null check (verdict in ('ok', 'ko', 'retest')),
    changed_by uuid,                                                  -- null : auteur effacé, ou inconnu (reprise)
    created_at timestamptz not null default now()
);
create index test_result_events_feature_idx on tracking.test_result_events (feature_id, created_at desc);
create index test_result_events_tester_idx on tracking.test_result_events (tester_id);
create index test_result_events_author_idx on tracking.test_result_events (changed_by) where changed_by is not null;

-- Verdicts déjà posés : repris comme première ligne de l'historique, à leur date (auteur : le testeur ; inconnu pour un
-- « à retester » antérieur, posé par l'équipe).
insert into tracking.test_result_events (tester_id, tester_role, feature_id, verdict, changed_by, created_at)
select tester_id, tester_role, feature_id, verdict, case when verdict = 'retest' then null else tester_id end, updated_at
from tracking.test_results;

revoke all on tracking.test_result_events from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.test_result_events to lingua_tracking;
    end if;
end;
$$;
