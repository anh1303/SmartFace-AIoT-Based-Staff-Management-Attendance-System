CREATE TABLE pi_update_devices (
  device_name text PRIMARY KEY,
  current_version text NOT NULL,
  previous_version text,
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pi_update_jobs (
  id uuid PRIMARY KEY,
  device_name text NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  version text NOT NULL,
  rollback boolean NOT NULL DEFAULT false,
  scheduled_at timestamptz,
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'QUEUED',
  bytes integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  message text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pi_update_one_active ON pi_update_jobs(device_name)
  WHERE status IN ('QUEUED','DOWNLOADING','READY','INSTALLING');
