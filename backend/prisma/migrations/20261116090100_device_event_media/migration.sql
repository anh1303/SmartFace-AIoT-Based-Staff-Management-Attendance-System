CREATE TABLE gate_open_events (
  id uuid PRIMARY KEY,
  device_name varchar(100) NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  status text NOT NULL DEFAULT 'REQUESTED',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gate_open_events_created_idx ON gate_open_events (created_at DESC);
CREATE TABLE device_event_photos (
  event_key text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('PENDING', 'READY', 'FAILED', 'MISSING', 'EXPIRED')),
  public_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
