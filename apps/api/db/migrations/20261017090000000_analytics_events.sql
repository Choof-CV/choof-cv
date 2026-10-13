-- Up Migration
-- Mesure (CDC §12.1 « Événements analytiques, erreurs, performance et suivi de conversion », §13 « Événement
-- analytique : action, contexte, date, version et identifiant pseudonymisé », §14 « Indicateurs de pilotage »).
-- Stockage dans la base de l'API : aucun service d'analyse externe (O-019 reste ouverte). Aucune donnée
-- personnelle : ni identifiant de compte, ni adresse, ni contenu ; l'auteur est un pseudonyme stable (HMAC).
-- Durée de conservation : O-014, ouverte (aucune purge automatique inventée).

-- Clé de pseudonymisation, aléatoire, propre à cette base (générateur sûr de PostgreSQL) : le pseudonyme d'un
-- compte reste stable d'un redémarrage à l'autre, sans jamais contenir son identifiant.
CREATE TABLE analytics_settings (
  id boolean NOT NULL DEFAULT true,
  pseudonym_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT analytics_settings_pkey PRIMARY KEY (id),
  CONSTRAINT analytics_settings_single_row_check CHECK (id),
  CONSTRAINT analytics_settings_key_check CHECK (pseudonym_key ~ '^[0-9a-f]{96}$')
);
INSERT INTO analytics_settings (pseudonym_key)
VALUES (replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

CREATE TABLE analytics_events (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  action text NOT NULL,
  version integer NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_hash text,
  outcome text NOT NULL,
  operation text NOT NULL,
  app_platform text,
  app_version text,
  CONSTRAINT analytics_events_pkey PRIMARY KEY (id),
  CONSTRAINT analytics_events_action_check CHECK (action ~ '^[a-z_]{1,64}$'),
  CONSTRAINT analytics_events_version_check CHECK (version >= 1),
  CONSTRAINT analytics_events_actor_check CHECK (actor_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT analytics_events_outcome_check CHECK (outcome IN ('success', 'failure')),
  CONSTRAINT analytics_events_operation_check CHECK (operation ~ '^[A-Za-z.:_-]{1,128}$'),
  CONSTRAINT analytics_events_platform_check CHECK (app_platform IN ('ios', 'android')),
  CONSTRAINT analytics_events_app_version_check CHECK (app_version ~ '^[0-9A-Za-z.+-]{1,32}$')
);
CREATE INDEX analytics_events_action_idx ON analytics_events (action, occurred_at DESC);
CREATE INDEX analytics_events_actor_idx ON analytics_events (actor_hash, occurred_at DESC)
  WHERE actor_hash IS NOT NULL;

-- Erreurs techniques (§14 « Technique : erreurs, crashs ») : API (réponses 5xx, tâches de fond) et application
-- mobile (erreurs non interceptées, appels en échec). Textes déjà masqués avant écriture (D-026).
CREATE TABLE technical_errors (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  name text NOT NULL,
  message text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}',
  app_platform text,
  app_version text,
  CONSTRAINT technical_errors_pkey PRIMARY KEY (id),
  CONSTRAINT technical_errors_source_check CHECK (source IN ('api', 'mobile')),
  CONSTRAINT technical_errors_name_check CHECK (char_length(name) BETWEEN 1 AND 200),
  CONSTRAINT technical_errors_message_check CHECK (char_length(message) <= 2001),
  CONSTRAINT technical_errors_context_check CHECK (jsonb_typeof(context) = 'object'),
  CONSTRAINT technical_errors_platform_check CHECK (app_platform IN ('ios', 'android')),
  CONSTRAINT technical_errors_app_version_check CHECK (app_version ~ '^[0-9A-Za-z.+-]{1,32}$')
);
CREATE INDEX technical_errors_time_idx ON technical_errors (source, occurred_at DESC);

-- Down Migration

DROP TABLE technical_errors;
DROP TABLE analytics_events;
DROP TABLE analytics_settings;
