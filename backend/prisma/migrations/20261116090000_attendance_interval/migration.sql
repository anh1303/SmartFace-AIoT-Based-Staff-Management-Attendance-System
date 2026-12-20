CREATE TABLE attendance_interval_setting (
  id integer PRIMARY KEY CHECK (id = 1),
  seconds integer NOT NULL CHECK (seconds BETWEEN 1 AND 1800)
);
