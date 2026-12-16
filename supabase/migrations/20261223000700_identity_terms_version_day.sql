-- Versions des textes juridiques datées au jour (16/12/2026) : « AAAA-MM » (versions déjà acceptées) ou « AAAA-MM-JJ »,
-- pour publier plusieurs versions dans le même mois. La version 2026-12-16 (écoles, journal des actions, camarades et
-- classement, messages entre élèves, suiveur obligatoire avant 15 ans, accord à l'analyse d'utilisation) est présentée
-- à chaque compte à sa prochaine connexion. Aucune table nouvelle.
alter table identity.terms_acceptances drop constraint terms_acceptances_version_check;
alter table identity.terms_acceptances add constraint terms_acceptances_version_check
    check (version ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$');

alter table identity.signup_requests drop constraint signup_requests_terms_version_check;
alter table identity.signup_requests add constraint signup_requests_terms_version_check
    check (terms_version ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$');
alter table identity.signup_requests drop constraint signup_requests_privacy_version_check;
alter table identity.signup_requests add constraint signup_requests_privacy_version_check
    check (privacy_version ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$');
