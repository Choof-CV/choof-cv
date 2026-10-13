-- Up Migration
-- Délais et disponibilité (CDC §12.2 « temps de réponse cible inférieur à deux secondes pour les écrans courants
-- hors traitement vidéo », §14 « Technique : erreurs, crashs, délais, taux d'échec vidéo et disponibilité du
-- service »). Mesures agrégées par l'API elle-même : aucun service de supervision externe (O-001 hébergement).
-- Aucune donnée personnelle : ni adresse appelée, ni identifiant, ni compte ; seulement le nom de l'opération.
-- Durée de conservation : O-014, ouverte (aucune purge automatique inventée).

-- Requêtes agrégées par minute, opération et nature (« standard » ou « upload » : envoi de fichier, exclu de
-- la cible de 2 s). `histogram` : nombre de requêtes par tranche de durée, bornes hautes en millisecondes
-- 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, puis au-delà (12 tranches).
CREATE TABLE api_request_metrics (
  bucket timestamptz NOT NULL,
  operation text NOT NULL,
  kind text NOT NULL,
  requests integer NOT NULL,
  server_errors integer NOT NULL,
  slow_requests integer NOT NULL,
  total_ms bigint NOT NULL,
  max_ms integer NOT NULL,
  histogram integer[] NOT NULL,
  CONSTRAINT api_request_metrics_pkey PRIMARY KEY (bucket, operation, kind),
  CONSTRAINT api_request_metrics_operation_check CHECK (operation ~ '^[A-Za-z.:_-]{1,128}$'),
  CONSTRAINT api_request_metrics_kind_check CHECK (kind IN ('standard', 'upload')),
  CONSTRAINT api_request_metrics_counts_check CHECK (
    requests > 0 AND server_errors BETWEEN 0 AND requests AND slow_requests BETWEEN 0 AND requests
    AND total_ms >= 0 AND max_ms >= 0
  ),
  CONSTRAINT api_request_metrics_histogram_check CHECK (
    array_ndims(histogram) = 1 AND cardinality(histogram) = 12
  )
);
CREATE INDEX api_request_metrics_bucket_idx ON api_request_metrics (bucket DESC);

-- Battement de l'API : une ligne par minute où au moins un processus de l'API tournait. La disponibilité
-- observée est la part des minutes couvertes ; une panne du réseau ou de l'hébergeur n'y apparaît pas.
CREATE TABLE api_heartbeats (
  minute timestamptz NOT NULL,
  CONSTRAINT api_heartbeats_pkey PRIMARY KEY (minute)
);

-- Down Migration

DROP TABLE api_heartbeats;
DROP TABLE api_request_metrics;
