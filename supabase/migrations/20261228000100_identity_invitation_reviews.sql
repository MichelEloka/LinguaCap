-- EVO-134 · Comptes invités validés par l'administration (décision du responsable produit du 22/12/2026).
--
-- Un compte ouvert par une invitation qui ne vient pas de l'administration attend la validation d'un administrateur
-- (droit signups.decide) avant d'accéder à l'application : élève invité par un professeur, élève ou professeur invité
-- par une école (principal ou référent), suiveur invité par un élève (ou par son professeur), compte de test invité par
-- un testeur. Jamais : l'invitation du premier administrateur, un administrateur nommé, un compte invité par
-- l'administration elle-même (elle a déjà décidé en invitant), une inscription publique (EVO-016, ses propres demandes).
-- Seuls les comptes créés après la mise en production sont concernés : le compte naît à l'activation du lien (première
-- connexion vérifiée), les comptes existants restent actifs.
--
-- identity.invitation_reviews : une demande par compte invité, liée à son invitation. À l'activation, le profil est créé
--   « pending » (sans professeur référent ni école) : les liens prévus par l'invitation restent en attente (référent et
--   école sur l'invitation, liens du suiveur rattachés mais sans échéance qui court, invitation d'école d'un professeur
--   gardée « pending »). Validation : le compte s'ouvre, les liens deviennent actifs comme à une activation ordinaire
--   (identity.account_activated, source invitation). Refus : liens retirés, compte effacé aussitôt (EVO-049). L'invité
--   reçoit un courriel ; l'invitant (professeur, principal, élève, testeur) un avis.
--   kind : teacher (élève invité par un professeur), school (élève ou professeur invité dans une école), follower
--   (suiveur), tester (compte de test invité par un testeur). invited_by : compte de l'invitant ; learner_id : élève suivi
--   (suiveur) ; school_id : école de l'invitation. status : awaiting_approval, approved, rejected ou withdrawn (retirée par
--   la personne depuis sa page d'attente). Une seule demande ouverte par compte.
-- Additif : l'ancienne version d'Identités ne lit ni n'écrit cette table (ses activations restent immédiates pendant le
-- déploiement).
-- Sort à l'effacement : E (lignes du compte invité supprimées) ; invitant ou décideur effacés : référence vidée (A).
-- Conservation : demandes closes purgées après 30 jours par le traitement quotidien, comme les demandes d'inscription.
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_identity (aussi dans infra/pilot/db-grants.sql).
create table identity.invitation_reviews (
    id uuid primary key default gen_random_uuid(),
    invitation_id uuid references identity.invitations (id) on delete set null,
    user_id uuid not null,
    email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
    display_name text not null check (length(btrim(display_name)) between 1 and 80),
    role text not null check (role in ('learner', 'teacher', 'follower')),
    language_id text check (language_id ~ '^[a-z]{2}$'),
    kind text not null check (kind in ('teacher', 'school', 'follower', 'tester')),
    invited_by uuid,
    learner_id uuid,
    school_id uuid,
    status text not null default 'awaiting_approval'
        check (status in ('awaiting_approval', 'approved', 'rejected', 'withdrawn')),
    decided_by uuid,
    decided_at timestamptz,
    decision_note text check (length(decision_note) <= 500),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (decided_at is null or status in ('approved', 'rejected'))
);
create unique index invitation_reviews_open_idx on identity.invitation_reviews (user_id)
    where status = 'awaiting_approval';
create index invitation_reviews_status_idx on identity.invitation_reviews (status, created_at);
create index invitation_reviews_invitation_idx on identity.invitation_reviews (invitation_id)
    where invitation_id is not null;
create index invitation_reviews_inviter_idx on identity.invitation_reviews (invited_by) where invited_by is not null;

revoke all on identity.invitation_reviews from public, anon, authenticated;

-- Temps réel (EVO-080) : la liste des demandes de l'administration se relit d'elle-même, comme pour les inscriptions.
select lingua_realtime.watch('identity.invitation_reviews', 'changed',
    array['signups', 'admins', 'select null::uuid[]']);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.invitation_reviews to lingua_identity;
    end if;
end;
$$;
