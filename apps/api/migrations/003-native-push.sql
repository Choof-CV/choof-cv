-- Native tokens are tied to the current opaque session. Old unbound registrations cannot receive push.
ALTER TABLE mobile_devices ADD COLUMN session_hash text
  REFERENCES auth_sessions(token_hash) ON DELETE CASCADE;
CREATE INDEX mobile_devices_session_idx ON mobile_devices(session_hash);
CREATE TABLE mobile_push_deliveries (
  notification_id uuid NOT NULL, notification_at timestamptz NOT NULL, device_hash text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(notification_id,notification_at,device_hash)
);
CREATE TABLE mobile_push_retries (
  notification_id uuid PRIMARY KEY, notification_at timestamptz NOT NULL, next_attempt_at timestamptz NOT NULL
);
