-- Waypoint schema. Single-user install: no user columns.

CREATE TABLE IF NOT EXISTS settings (
  id integer PRIMARY KEY CHECK (id = 1),
  daily_goal_hours double precision NOT NULL,
  overall_deadline text,
  study_multiplier double precision NOT NULL
);

INSERT INTO settings (id, daily_goal_hours, overall_deadline, study_multiplier)
VALUES (1, 3, NULL, 1.5)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS courses (
  id text PRIMARY KEY,
  name text NOT NULL,
  playlist_id text,
  playlist_url text,
  position integer NOT NULL,
  start_date text NOT NULL,
  deadline text NOT NULL
);

CREATE TABLE IF NOT EXISTS topics (
  id text PRIMARY KEY,
  course_id text NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position integer NOT NULL,
  video_id text,
  original_title text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  duration_seconds integer NOT NULL DEFAULT 0,
  completed_at text,
  not_today_date text,
  ai jsonb NOT NULL DEFAULT '{"status":"pending"}'::jsonb,
  must_know jsonb NOT NULL DEFAULT '[]'::jsonb,
  tasks jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS topics_course_position_idx ON topics (course_id, position);

CREATE TABLE IF NOT EXISTS optional_tasks (
  id text PRIMARY KEY,
  text text NOT NULL,
  estimated_minutes integer,
  done boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0
);
