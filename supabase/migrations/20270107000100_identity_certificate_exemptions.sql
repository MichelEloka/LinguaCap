-- EVO-142 · exemption du certificat d'un professeur et titre de professeur en attente visible des élèves (décisions du
-- 22/12/2026).
--
-- identity.certificate_exemptions : exemption du certificat de langue d'un professeur, décidée par un administrateur qui
--   a le droit certificates.exempt (délégable par le chef et le supra administrateur, qui l'ont d'office). Le titre de
--   professeur est alors acquis : il enseigne de A1 jusqu'au niveau choisi (level_code, A1 à B2) inclus, sans la règle
--   « strictement inférieur » des certificats. Motif obligatoire (journal « qui a fait quoi », jamais pour le supra
--   administrateur). Une exemption en cours au plus par professeur (revoked_at null) ; le retrait, en cas d'erreur, par
--   le chef ou le supra administrateur seulement, avec un motif : la ligne reste (historique), le professeur repasse au
--   statut de ses certificats et de son délai. Avec un certificat vérifié, la qualification la plus favorable des deux
--   s'applique (niveaux enseignables les plus étendus).
-- identity.teacher_title_notices : élèves déjà informés du titre de leur professeur (un par couple élève–professeur) :
--   avis « Votre professeur est en attente de certificat » au rattachement, et une fois pour les élèves déjà rattachés
--   à un professeur sans titre à la mise en production (traitement quotidien, rejouable) ; noté aussi quand le titre est
--   acquis (avis « titre acquis ») ou que l'exemption est retirée (sans avis), pour que le traitement quotidien ne les
--   prévienne pas après coup. La ligne est retirée quand l'élève quitte ce professeur (un retour le prévient de nouveau).
--
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) :
--   certificate_exemptions : E (professeur supprimé : son exemption disparaît avec lui) ; granted_by et revoked_by : A
--   (vidés quand l'administrateur auteur est supprimé, l'exemption ou son retrait reste) ;
--   teacher_title_notices : E (élève ou professeur supprimé).
-- Migration additive : nouvelles tables et contrainte élargie ; l'ancien service Identités ne les lit pas (il ignore
-- l'exemption et le nouveau droit). Droits de lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les
-- rôles après les migrations).

create table identity.certificate_exemptions (
    id uuid primary key default gen_random_uuid(),
    teacher_id uuid not null references identity.profiles (id),
    level_code text not null
        constraint certificate_exemptions_level_check check (level_code in ('A1', 'A2', 'B1', 'B2')),
    reason text not null constraint certificate_exemptions_reason_check check (char_length(reason) between 1 and 500),
    granted_by uuid references identity.profiles (id),
    granted_at timestamptz not null default now(),
    revoked_at timestamptz,
    revoked_by uuid references identity.profiles (id),
    revoked_reason text
        constraint certificate_exemptions_revoked_reason_check check (char_length(revoked_reason) between 1 and 500),
    constraint certificate_exemptions_revoked_check check ((revoked_at is null) = (revoked_reason is null))
);
-- Une exemption en cours au plus par professeur.
create unique index certificate_exemptions_current_idx on identity.certificate_exemptions (teacher_id)
    where revoked_at is null;
create index certificate_exemptions_teacher_idx on identity.certificate_exemptions (teacher_id, granted_at desc);
create index certificate_exemptions_granted_by_idx on identity.certificate_exemptions (granted_by)
    where granted_by is not null;
create index certificate_exemptions_revoked_by_idx on identity.certificate_exemptions (revoked_by)
    where revoked_by is not null;
revoke all on identity.certificate_exemptions from public, anon, authenticated;

create table identity.teacher_title_notices (
    learner_id uuid not null references identity.profiles (id),
    teacher_id uuid not null references identity.profiles (id),
    sent_at timestamptz not null default now(),
    primary key (learner_id, teacher_id)
);
create index teacher_title_notices_teacher_idx on identity.teacher_title_notices (teacher_id);
revoke all on identity.teacher_title_notices from public, anon, authenticated;

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate', 'schools.manage', 'identities.verify', 'certificates.verify',
        'certificates.grade', 'certificates.exempt'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.certificate_exemptions to lingua_identity;
        grant select, insert, delete on identity.teacher_title_notices to lingua_identity;
    end if;
end;
$$;
