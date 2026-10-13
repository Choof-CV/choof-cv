-- Up Migration
-- Origine des inscriptions (CDC §14 « Acquisition : inscriptions, origine… », arbitrage A14 : « origine technique
-- si disponible (plateforme, lien) ; coût par inscription calculé hors application »). Plateforme de l'application
-- (en-tête contrôlé) et code de source du lien d'inscription (ex. « salon-casablanca ») : jamais une adresse, un
-- identifiant ni une donnée personnelle. Absents pour les comptes créés avant cette migration ou sans lien.
ALTER TABLE users
  ADD COLUMN signup_platform text,
  ADD COLUMN signup_source text,
  ADD CONSTRAINT users_signup_platform_check CHECK (signup_platform IN ('ios', 'android')),
  ADD CONSTRAINT users_signup_source_check CHECK (signup_source ~ '^[a-z0-9][a-z0-9_-]{0,39}$');

-- Down Migration

ALTER TABLE users
  DROP CONSTRAINT users_signup_source_check,
  DROP CONSTRAINT users_signup_platform_check,
  DROP COLUMN signup_source,
  DROP COLUMN signup_platform;
