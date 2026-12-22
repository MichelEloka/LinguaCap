-- EVO-108 à EVO-111 · certificats LinguaKlar et professeurs certifiés (décisions du 16/12/2026).
--
-- identity.language_certificates : certificats de langue d'un compte.
--   - kind linguaklar (EVO-108) : délivré par Évaluations à la réussite d'un examen de passage (A1 à B2), par
--     POST /v1/internal/identity/certificates, rejouable : une tentative (exam_attempt_id) donne un seul certificat.
--     Code public LK-<niveau>-XXXX-XXXX (alphabet sans 0, O, 1, I, L), nom du titulaire figé à la délivrance, titre de
--     l'examen et résultats par compétence (skills : [{ skill: lecture|ecoute|ecrit|oral, score 0-100 }]). Status valid,
--     ou revoked (retiré par l'administration qui a le droit certificates.verify, avec motif) : la page publique le dit.
--   - kind external (EVO-109) : certificat Goethe, telc, ÖSD, TestDaF, DSH ou autre, niveau B1 à C2, déposé par un
--     professeur (ou un élève qui veut le devenir) avec son scan dans l'espace privé de Médias (media.identity_documents,
--     purpose certificate, migration suivante). Status uploading (dépôt réservé, pas encore finalisé : jamais montré,
--     supprimé après un jour par le traitement quotidien), pending (à vérifier), verified, refused (motif) ou withdrawn
--     (retiré par son auteur avant la décision). Le scan est effacé dès la décision ou le retrait (file_erased_at),
--     rattrapé par le traitement quotidien ; le profil public n'en montre qu'un résumé (organisme, niveau, année).
--   Un seul certificat externe à vérifier par compte à la fois.
-- identity.teacher_applications (EVO-111) : « Devenir professeur », demande d'un élève majeur (âge déclaré :
--   adult_declared_at) titulaire d'un certificat LinguaKlar B1 ou plus (certificate_id) ; décision de l'administration
--   (droit signups.decide). À l'approbation, le compte devient professeur ; paths_closed_at : parcours d'élève clos chez
--   Apprentissage (rejoué par le traitement quotidien tant qu'il est vide).
-- identity.certificate_reminders (EVO-110) : rappels envoyés aux professeurs sans certificat vérifié (jour 0 à
--   l'arrivée, puis J+7, J+14, J+21, J+27 et J+29 de leur délai ; jour 30 : délai passé), pour qu'un traitement rejoué
--   n'en renvoie aucun. deadline_at : échéance à laquelle le rappel se rapporte (null : professeur sans délai).
-- identity.profiles.certificate_deadline_at (EVO-110) : échéance du certificat d'un professeur déjà inscrit à la mise en
--   production : 30 jours à partir de cette migration (stockée, jamais codée en dur). Jusqu'à elle, le professeur
--   enseigne comme avant ; ensuite, sans certificat vérifié, il garde ses élèves actuels mais quitte l'annuaire et ne
--   prend plus de nouvel élève. Un professeur arrivé après la mise en production n'a pas de délai.
-- Droits certificates.verify (vérifier les certificats externes, retirer un certificat LinguaKlar) et
-- certificates.grade (corriger l'écrit et l'oral des examens de passage comme correcteur indépendant) : supra et chef
-- administrateur par défaut, délégables.
--
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) :
--   language_certificates : E (titulaire supprimé : un certificat LinguaKlar n'est plus vérifiable, la page publique
--   répond « Aucun certificat ne porte ce code. » ; scan effacé par Médias et Identités) ; decided_by et revoked_by : A
--   (vidés quand l'administrateur auteur est supprimé, la décision reste) ;
--   teacher_applications : E (demandeur supprimé) ; decided_by : A ;
--   certificate_reminders : E ; profiles.certificate_deadline_at : A (vidée sur la pierre tombale).
-- Migration additive : colonne facultative, contrainte élargie, nouvelles tables ; l'ancien service Identités ne les lit
-- pas. Droits de lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

alter table identity.profiles add column certificate_deadline_at timestamptz;

-- Professeurs déjà inscrits (actifs, désactivés ou en attente de validation) : 30 jours à partir de la mise en production.
update identity.profiles set certificate_deadline_at = now() + interval '30 days'
where role = 'teacher' and status <> 'erased' and certificate_deadline_at is null;

create table identity.language_certificates (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references identity.profiles (id),
    kind text not null constraint language_certificates_kind_check check (kind in ('linguaklar', 'external')),
    level_code text not null
        constraint language_certificates_level_check check (level_code in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    status text not null constraint language_certificates_status_check
        check (status in ('valid', 'revoked', 'uploading', 'pending', 'verified', 'refused', 'withdrawn')),
    -- Certificat LinguaKlar.
    code text constraint language_certificates_code_key unique constraint language_certificates_code_check
        check (code ~ '^LK-(A1|A2|B1|B2)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$'),
    holder_name text constraint language_certificates_holder_check check (char_length(holder_name) between 1 and 140),
    exam_attempt_id uuid constraint language_certificates_attempt_key unique,
    exam_title text constraint language_certificates_title_check check (char_length(exam_title) between 1 and 200),
    skills jsonb constraint language_certificates_skills_check check (jsonb_typeof(skills) = 'array'),
    issued_at timestamptz,
    revoked_at timestamptz,
    revoked_reason text constraint language_certificates_revoked_reason_check
        check (char_length(revoked_reason) between 1 and 500),
    revoked_by uuid references identity.profiles (id),
    -- Certificat externe.
    organization text constraint language_certificates_organization_check
        check (organization in ('goethe', 'telc', 'osd', 'testdaf', 'dsh', 'other')),
    certificate_number text
        constraint language_certificates_number_check check (char_length(certificate_number) between 4 and 40),
    issued_on date,
    document_id uuid constraint language_certificates_document_key unique,
    mime_type text constraint language_certificates_mime_check
        check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
    submitted_at timestamptz,
    decided_at timestamptz,
    decided_by uuid references identity.profiles (id),
    refusal_reason text constraint language_certificates_refusal_check check (char_length(refusal_reason) between 1 and 500),
    file_erased_at timestamptz,
    created_at timestamptz not null default now(),
    constraint language_certificates_shape_check check (
        kind = 'linguaklar' and status in ('valid', 'revoked') and level_code in ('A1', 'A2', 'B1', 'B2')
            and code is not null and holder_name is not null and exam_attempt_id is not null and exam_title is not null
            and skills is not null and issued_at is not null and organization is null and document_id is null
        or kind = 'external' and status in ('uploading', 'pending', 'verified', 'refused', 'withdrawn')
            and level_code in ('B1', 'B2', 'C1', 'C2') and organization is not null and certificate_number is not null
            and issued_on is not null and document_id is not null and code is null and exam_attempt_id is null),
    constraint language_certificates_revoked_check check ((status = 'revoked') = (revoked_at is not null)),
    constraint language_certificates_submitted_check check (status = 'uploading' or kind = 'linguaklar'
        or submitted_at is not null and mime_type is not null),
    constraint language_certificates_decided_check check (status not in ('verified', 'refused', 'withdrawn')
        or decided_at is not null),
    constraint language_certificates_refused_check check (status <> 'refused' or refusal_reason is not null)
);
create index language_certificates_user_idx on identity.language_certificates (user_id, created_at desc);
-- Un certificat externe à vérifier au plus par compte.
create unique index language_certificates_pending_idx on identity.language_certificates (user_id)
    where status = 'pending';
-- Doublons entre comptes (contrôle automatique) : même organisme, même numéro (sans espaces ni ponctuation).
create index language_certificates_number_idx on identity.language_certificates
    (organization, upper(regexp_replace(certificate_number, '[^A-Za-z0-9]', '', 'g')))
    where kind = 'external';
-- File de l'administration, et scans à effacer après la décision.
create index language_certificates_review_idx on identity.language_certificates (status, submitted_at)
    where kind = 'external';
create index language_certificates_erase_idx on identity.language_certificates (decided_at)
    where kind = 'external' and file_erased_at is null and status in ('verified', 'refused', 'withdrawn');
create index language_certificates_decided_by_idx on identity.language_certificates (decided_by)
    where decided_by is not null;
create index language_certificates_revoked_by_idx on identity.language_certificates (revoked_by)
    where revoked_by is not null;
revoke all on identity.language_certificates from public, anon, authenticated;

create table identity.teacher_applications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references identity.profiles (id),
    motivation text not null constraint teacher_applications_motivation_check check (char_length(motivation) between 1 and 2000),
    languages text[] not null default '{}',
    certificate_id uuid references identity.language_certificates (id) on delete set null,
    level_code text not null constraint teacher_applications_level_check check (level_code in ('B1', 'B2', 'C1', 'C2')),
    adult_declared_at timestamptz not null,
    status text not null default 'pending'
        constraint teacher_applications_status_check check (status in ('pending', 'approved', 'refused')),
    submitted_at timestamptz not null default now(),
    decided_at timestamptz,
    decided_by uuid references identity.profiles (id),
    refusal_reason text constraint teacher_applications_refusal_check check (char_length(refusal_reason) between 1 and 500),
    paths_closed_at timestamptz,
    constraint teacher_applications_decided_check check (status = 'pending' or decided_at is not null),
    constraint teacher_applications_refused_check check (status <> 'refused' or refusal_reason is not null)
);
-- Une demande en attente au plus par compte.
create unique index teacher_applications_pending_idx on identity.teacher_applications (user_id) where status = 'pending';
create index teacher_applications_user_idx on identity.teacher_applications (user_id, submitted_at desc);
create index teacher_applications_queue_idx on identity.teacher_applications (submitted_at) where status = 'pending';
create index teacher_applications_closing_idx on identity.teacher_applications (decided_at)
    where status = 'approved' and paths_closed_at is null;
create index teacher_applications_decided_by_idx on identity.teacher_applications (decided_by)
    where decided_by is not null;
revoke all on identity.teacher_applications from public, anon, authenticated;

create table identity.certificate_reminders (
    teacher_id uuid not null references identity.profiles (id),
    deadline_at timestamptz,
    day smallint not null constraint certificate_reminders_day_check check (day in (0, 7, 14, 21, 27, 29, 30)),
    sent_at timestamptz not null default now()
);
create unique index certificate_reminders_key on identity.certificate_reminders
    (teacher_id, day, coalesce(deadline_at, '-infinity'::timestamptz));
revoke all on identity.certificate_reminders from public, anon, authenticated;

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate', 'schools.manage', 'identities.verify', 'certificates.verify',
        'certificates.grade'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.language_certificates to lingua_identity;
        grant select, insert, update, delete on identity.teacher_applications to lingua_identity;
        grant select, insert, delete on identity.certificate_reminders to lingua_identity;
    end if;
end;
$$;
