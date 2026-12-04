import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS profiles (
  id         TEXT PRIMARY KEY,
  nickname   TEXT NOT NULL,
  allergies  TEXT NOT NULL DEFAULT '[]',
  diet       TEXT NOT NULL DEFAULT 'none',
  dislikes   TEXT NOT NULL DEFAULT '[]',
  skill      TEXT NOT NULL DEFAULT 'beginner',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_recipes (
  id         TEXT NOT NULL,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipe     TEXT NOT NULL,
  title      TEXT NOT NULL,
  memo       TEXT NOT NULL DEFAULT '',
  rating     INTEGER,
  saved_at   TEXT NOT NULL,
  PRIMARY KEY (profile_id, id)
);

CREATE INDEX IF NOT EXISTS saved_recipes_by_time ON saved_recipes (profile_id, saved_at DESC);
`;

/** Open (and create if needed) the SQLite database. Use ':memory:' in tests. */
export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}
