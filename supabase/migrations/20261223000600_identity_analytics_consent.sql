-- Consentement à l'analyse d'utilisation (16/12/2026, plan des écoles §9) : FACULTATIF, non coché par défaut, donné à
-- l'inscription (e-mail ou Google) ou dans « Mon profil › Préférences », retirable à tout moment. Sans accord, le compte
-- est écarté des indicateurs et statistiques de l'administration (comme un compte de test).
--
-- Sort à l'effacement d'un compte (EVO-049) : profiles.analytics_consent et analytics_consent_at remis à faux et vidés
-- sur la pierre tombale (A) ; signup_requests.analytics_consent suit la demande (E avec elle).
--
-- analytics_consent_at : date de la dernière décision (accord ou retrait), null tant que la personne n'a rien décidé.
alter table identity.profiles
    add column analytics_consent boolean not null default false,
    add column analytics_consent_at timestamptz;

alter table identity.signup_requests
    add column analytics_consent boolean not null default false;
