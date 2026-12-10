-- Vague 4 · EVO-023 annuaire des professeurs et demande de suivi (décisions Q3 = A et Q4 = A).
-- Migration additive, compatible avec la version précédente du service Identités pendant le déploiement : nouvelle
-- table et colonnes facultatives, que l'ancien service ignore.
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) :
--   teacher_requests : E (élève ou professeur supprimé ; les chiffres restent dans les événements, sans message) ;
--   teacher_profiles.directory_hidden_* : A (motif de masquage vidé avec la présentation).

-- Demande de suivi d'un élève autonome à un professeur de l'annuaire : une demande en attente à la fois par élève,
-- réponse sous 7 jours (expiration par le traitement quotidien), relais vers Apprentissage (contrat soumis au
-- professeur) marqué par handover_at, rejoué tant qu'il est nul.
create table identity.teacher_requests (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null references identity.profiles(id),
    teacher_id uuid not null references identity.profiles(id),
    language_id text not null check (language_id ~ '^[a-z]{2}$'),
    message text not null default '' check (length(message) <= 500),
    status text not null default 'pending'
        check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired', 'withdrawn')),
    decline_reason text check (decline_reason in ('full', 'levels', 'availability', 'other')),
    decline_message text check (length(decline_message) <= 300),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    decided_at timestamptz,
    decided_by uuid,
    handover_at timestamptz,
    check ((status = 'declined') = (decline_reason is not null)),
    check (decline_message is null or status = 'declined'),
    check ((status = 'pending') = (decided_at is null)),
    check (handover_at is null or status = 'accepted'),
    check (learner_id <> teacher_id)
);
create unique index teacher_requests_pending_idx on identity.teacher_requests (learner_id) where status = 'pending';
create index teacher_requests_teacher_idx on identity.teacher_requests (teacher_id, status, created_at);
-- Débit : trois demandes par élève sur 30 jours ; expiration et relais du traitement quotidien.
create index teacher_requests_learner_idx on identity.teacher_requests (learner_id, created_at);
create index teacher_requests_expiry_idx on identity.teacher_requests (expires_at) where status = 'pending';
create index teacher_requests_handover_idx on identity.teacher_requests (decided_at)
    where status = 'accepted' and handover_at is null;

-- Masquage d'une fiche de l'annuaire par l'administration (modération), avec son motif.
alter table identity.teacher_profiles
    add column directory_hidden_at timestamptz,
    add column directory_hidden_by uuid,
    add column directory_hidden_reason text check (length(directory_hidden_reason) <= 300),
    add constraint teacher_profiles_directory_hidden_check
        check ((directory_hidden_at is null) = (directory_hidden_by is null)
               and (directory_hidden_at is not null or directory_hidden_reason is null));

revoke all on identity.teacher_requests from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.teacher_requests to lingua_identity;
    end if;
end;
$$;
