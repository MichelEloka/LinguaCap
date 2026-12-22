-- EVO-154 · Défi en direct d'un camarade et quiz en solo ; EVO-155 · Longueur des quiz (5, 10 ou 20 questions).
--
-- assessment.live_matches (salles des parties rapides, EVO-141) gagne :
-- - kind : quick (partie rapide, 2 à 4 élèves du même niveau, comme avant), duel (défi en direct : salle privée du
--   lanceur et d'un camarade de son école ou d'une classe commune, au niveau le plus bas des deux ; 2 minutes pour
--   accepter), solo (quiz seul, salle créée déjà commencée) ;
-- - invitee_id, invitee_name : camarade défié et son nom court figé (« Prénom I. ») pour l'écran du lanceur ;
-- - question_count : longueur choisie par le lanceur (5, 10 ou 20 ; 10 pour les salles existantes) ; en partie rapide,
--   celui qui rejoint prend la longueur de la salle ;
-- - decided_at : acceptation, refus ou délai passé d'un défi ;
-- - états declined (refusé) et missed (pas de réponse à temps) : le lanceur est prévenu par Suivi et peut envoyer un
--   défi en différé.
-- Événements (sujet « live », learner_id vide) : assessment.live_duel_invited (avis, vignette et notification au camarade,
-- jamais de notification sur l'appareil de 21 h à 8 h, Paris), assessment.live_duel_declined et
-- assessment.live_duel_missed (avis au lanceur). assessment.live_match_waiting porte aussi questionCount et game.
--
-- Sort à l'effacement d'un compte (POST /v1/internal/assessments/erasure) : salles lancées (E, comme avant) et défis
-- reçus (invitee_id : E, salle supprimée avec ses places). Export : liveMatches (kind, questionCount) et
-- liveDuelInvitations (défis reçus : niveau, état, longueur, dates ; jamais l'identifiant du lanceur).
-- Droits : aucune table nouvelle (lingua_assessment garde SELECT, INSERT, UPDATE, DELETE sur live_matches).

alter table assessment.live_matches
    add column kind text not null default 'quick' constraint live_matches_kind_check check (kind in ('quick', 'duel', 'solo')),
    add column invitee_id uuid,
    add column invitee_name text constraint live_matches_invitee_name_check
        check (invitee_name is null or char_length(invitee_name) between 1 and 80),
    add column question_count smallint not null default 10
        constraint live_matches_question_count_check check (question_count in (5, 10, 20)),
    add column decided_at timestamptz;

alter table assessment.live_matches add constraint live_matches_duel_check check ((kind = 'duel') = (invitee_id is not null));

alter table assessment.live_matches drop constraint if exists live_matches_status_check;
alter table assessment.live_matches add constraint live_matches_status_check
    check (status in ('waiting', 'started', 'cancelled', 'expired', 'declined', 'missed'));

-- Recherche d'une salle à rejoindre : parties rapides seulement (un défi est privé, un quiz en solo ne s'attend pas).
drop index if exists assessment.live_matches_waiting_idx;
create index live_matches_waiting_idx on assessment.live_matches (level_code, created_at)
    where status = 'waiting' and kind = 'quick';
create index live_matches_invitee_idx on assessment.live_matches (invitee_id, created_at desc) where invitee_id is not null;

revoke all on assessment.live_matches from public, anon, authenticated;
