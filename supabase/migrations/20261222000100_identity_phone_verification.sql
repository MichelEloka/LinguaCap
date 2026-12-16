-- EVO-096 · Vérification du numéro de téléphone par un code SMS (Twilio Verify, appelé par Identités seulement).
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (colonnes facultatives, table
-- neuve). En sommeil tant que Twilio n'est pas configuré (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,
-- TWILIO_VERIFY_SERVICE_SID) : rien n'est alors exigé, envoyé ni écrit.
-- - identity.profiles : phone (numéro vérifié, forme E.164), phone_pending (numéro auquel un code a été demandé et qui
--   attend sa vérification), phone_verified_at (date de la vérification, jamais sans numéro). Seule l'administration
--   lit le numéro d'un autre compte.
-- - identity.phone_checks : journal des envois de code (send) et des essais de code (check), pour les débits par
--   compte, par numéro et pour toute la plateforme, et pour l'audit ; jamais le code lui-même. Lignes jamais
--   modifiées ; purgées à 30 jours par le traitement quotidien d'Identités.
-- Sort à l'effacement d'un compte : phone, phone_pending et phone_verified_at remis à null avec le reste du profil (A) ;
-- identity.phone_checks effacée (E).
-- Droits de lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

alter table identity.profiles
    add column phone text
        constraint profiles_phone_check check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
    add column phone_pending text
        constraint profiles_phone_pending_check check (phone_pending is null or phone_pending ~ '^\+[1-9][0-9]{7,14}$'),
    add column phone_verified_at timestamptz,
    add constraint profiles_phone_verified_check check (phone is not null or phone_verified_at is null);

-- Un même numéro vérifié sur cinq comptes au plus : comptes qui portent déjà le numéro.
create index profiles_phone_idx on identity.profiles (phone) where phone is not null;

create table identity.phone_checks (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references identity.profiles (id) on delete cascade,
    phone text not null,
    action text not null check (action in ('send', 'check')),
    outcome text not null check (outcome in ('sent', 'approved', 'refused', 'failed')),
    created_at timestamptz not null default now()
);
create index phone_checks_user_idx on identity.phone_checks (user_id, created_at desc);
create index phone_checks_phone_idx on identity.phone_checks (phone, created_at desc);
create index phone_checks_created_idx on identity.phone_checks (created_at);
revoke all on identity.phone_checks from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, delete on identity.phone_checks to lingua_identity;
    end if;
end $$;
