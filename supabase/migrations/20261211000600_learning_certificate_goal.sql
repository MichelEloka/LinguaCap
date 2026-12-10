-- Vague 4 · objectif « obtenir un certificat » (EVO-021, décision Q7 = B) et relais d'un élève autonome accepté par un
-- professeur (EVO-023, décision Q4 = A).
-- Le certificat visé est une COPIE de l'entrée d'équivalence du catalogue au moment du choix ({ name, issuer, format,
-- levelCode } : les équivalences n'ont pas d'identifiant stable) ; il fixe le niveau visé. Avec la date de la session
-- d'examen (facultative), il entre dans le parcours et dans les termes du contrat, et se change par avenant. Deux
-- examens blancs au format (activités de séance de genre « mock », famille d'examens blancs dans mock_family) sont
-- planifiés dans le dernier niveau ; la tentative d'Évaluations qui en termine un est gardée dans mock_attempt_id.
-- Relais (§8.6 du plan) : l'acceptation d'une demande de suivi soumet le contrat en vigueur au nouveau professeur
-- (contrat suivant proposé par « system », en attente du professeur) ; la demande qui l'a ouvert (handover_request_id)
-- rend le relais idempotent quand Identités le rejoue.
-- Additive et compatible avec le service en place : colonnes nulles, contrainte de genre élargie. Les clés absentes
-- comptent comme invalides (coalesce : jsonb_typeof d'une clé absente vaut null, qu'un check laisserait passer).
-- Sort à l'effacement (contracts/README.md:179, LearningErasure) : paths et contracts.target_certificate G (intitulé du
-- catalogue) ; paths et contracts.certificate_exam_date A (date de session de l'élève, vidée) ;
-- session_activities.mock_family et mock_attempt_id G (famille, identifiant) ; contracts.handover_request_id G
-- (identifiant de la demande, elle-même effacée chez Identités).
-- Droits : inchangés (tables déjà ouvertes à lingua_learning, infra/pilot/db-grants.sql).

alter table learning.paths
    add column target_certificate jsonb
        check (target_certificate is null or (jsonb_typeof(target_certificate) = 'object'
            and octet_length(target_certificate::text) <= 512
            and coalesce(jsonb_typeof(target_certificate -> 'name'), '') = 'string'
            and coalesce(jsonb_typeof(target_certificate -> 'levelCode'), '') = 'string')),
    add column certificate_exam_date date,
    add constraint paths_certificate_level_check
        check (target_certificate is null or target_certificate ->> 'levelCode' = target_level),
    add constraint paths_exam_date_check check (certificate_exam_date is null or target_certificate is not null);

alter table learning.contracts
    add column target_certificate jsonb
        check (target_certificate is null or (jsonb_typeof(target_certificate) = 'object'
            and octet_length(target_certificate::text) <= 512
            and coalesce(jsonb_typeof(target_certificate -> 'name'), '') = 'string'
            and coalesce(jsonb_typeof(target_certificate -> 'levelCode'), '') = 'string')),
    add column certificate_exam_date date,
    add column handover_request_id uuid,
    add constraint contracts_certificate_level_check
        check (target_certificate is null or target_certificate ->> 'levelCode' = target_level),
    add constraint contracts_exam_date_check check (certificate_exam_date is null or target_certificate is not null),
    add constraint contracts_handover_check check (handover_request_id is null or proposed_by = 'system');
create unique index contracts_handover_idx on learning.contracts (handover_request_id)
    where handover_request_id is not null;

alter table learning.session_activities
    drop constraint session_activities_kind_check,
    add constraint session_activities_kind_check
        check (kind in ('lesson', 'exercise', 'review', 'assessment', 'mission', 'resource', 'mock')),
    add column mock_family text check (mock_family ~ '^[a-z]{2,20}$'),
    add column mock_attempt_id uuid,
    add constraint session_activities_mock_check
        check ((kind = 'mock') = (mock_family is not null) and (mock_attempt_id is null or kind = 'mock'));
