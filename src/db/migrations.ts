// Port of the schema migrations in ios/LocalCachingClient.swift (Apache-2.0,
// David Sansome). SQL is kept verbatim so an existing iOS local-cache file could
// be read by the Linux client, and so migration bugs stay identical.
//
// Quoting note: the Swift/FMDB version wrote empty defaults as "" (double quotes).
// Node's SQLite build has DQS disabled, so those are ported as '' here — same value,
// stricter literal. Migration semantics are otherwise verbatim.
//
// Versions 9..18; a fresh database jumps to INITIAL_SCHEMA_VERSION first, exactly
// like the original (`if currentVersion == 0 { currentVersion = kInitialSchemaVersion }`).

export const INITIAL_SCHEMA_VERSION = 8
export const SCHEMA_VERSION = 18

/** Index i holds the migration that upgrades version INITIAL_SCHEMA_VERSION + 1 + i. */
export const MIGRATIONS: readonly string[] = [
  // Version 9.
  `
    CREATE TABLE sync (
      assignments_updated_after TEXT,
      study_materials_updated_after TEXT,
      subjects_updated_after TEXT,
      voice_actors_updated_after TEXT
    );
    INSERT INTO sync (
      assignments_updated_after,
      study_materials_updated_after,
      subjects_updated_after,
      voice_actors_updated_after
    ) VALUES ('', '', '', '');
    CREATE TABLE assignments (
      id INTEGER PRIMARY KEY,
      subject_id INTEGER,
      pb BLOB
    );
    CREATE TABLE pending_progress (
      id INTEGER PRIMARY KEY,
      pb BLOB
    );
    CREATE TABLE study_materials (
      id INTEGER PRIMARY KEY,
      pb BLOB
    );
    CREATE TABLE user (
      id INTEGER PRIMARY KEY CHECK (id = 0),
      pb BLOB
    );
    CREATE TABLE pending_study_materials (
      id INTEGER PRIMARY KEY
    );
    CREATE TABLE subject_progress (
      id INTEGER PRIMARY KEY,
      level INTEGER,
      srs_stage INTEGER,
      subject_type INTEGER
    );
    CREATE TABLE subjects (
      id INTEGER PRIMARY KEY,
      japanese TEXT,
      level INTEGER,
      type INTEGER,
      pb BLOB
    );
    CREATE TABLE error_log (
      date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      stack TEXT,
      code INTEGER,
      description TEXT,
      request_url TEXT,
      response_url TEXT,
      request_data TEXT,
      request_headers TEXT,
      response_headers TEXT,
      response_data TEXT
    );
    CREATE TABLE level_progressions (
      id INTEGER PRIMARY KEY,
      level INTEGER,
      pb BLOB
    );
    CREATE TABLE voice_actors (
      id INTEGER PRIMARY KEY,
      pb BLOB
    );
    CREATE TABLE audio_urls (
      subject_id INTEGER,
      voice_actor_id INTEGER,
      level INTEGER,
      url STRING,
      PRIMARY KEY (subject_id, voice_actor_id)
    );

    CREATE INDEX idx_subject_id ON assignments (subject_id);
    CREATE INDEX idx_japanese ON subjects (japanese);
    CREATE INDEX idx_level ON subjects (level);
    CREATE INDEX idx_audio_url_by_level ON audio_urls (level, voice_actor_id);
    `,

  // Version 10. Only added to set the assignment is_kana_only_vocab field.
  '',

  // Version 11. Most recent mistake time, for recent-mistake reviews.
  'ALTER TABLE subject_progress ADD COLUMN last_mistake_time TIMESTAMP;',

  // Version 12. Review stats and their sync marker.
  `
    ALTER TABLE sync ADD COLUMN review_stats_updated_after TEXT DEFAULT '';

    CREATE TABLE review_stats (
        id INTEGER PRIMARY KEY,
        subject_id INTEGER,
        pb BLOB
    );
    CREATE INDEX idx_stat_subject_id ON review_stats (subject_id);
    `,

  // Version 13. WaniKani sometimes re-issues an assignment ID for a subject; keep
  // only the newest (highest ID) assignment per subject.
  `
    DELETE FROM assignments WHERE id NOT IN (
      SELECT MAX(id) FROM assignments GROUP BY subject_id
    );
    `,

  // Version 14. New parts of speech: clear the sync marker so subjects re-download.
  "UPDATE sync SET subjects_updated_after = '';",
  // Version 15 — local Hán Việt dictionary (Mazii data from the bundled resource).
  `
    CREATE TABLE hanviet (
      word TEXT PRIMARY KEY,
      reading TEXT,
      han TEXT
    ) WITHOUT ROWID;
    CREATE TABLE hanviet_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `,
  // Version 16 — wrong answers made in this app, for the dashboard's recent-mistakes list.
  `
    CREATE TABLE review_mistakes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      task TEXT NOT NULL,
      answer TEXT,
      at INTEGER NOT NULL
    );
    CREATE INDEX idx_mistake_at ON review_mistakes (at);
  `,
  // Version 17 — Hán Việt fetched from Mazii's API for words the bundled dictionary lacks.
  // `han` is '' when Mazii had nothing, so the miss is cached too (with a TTL, see hanViet.ts).
  `
    CREATE TABLE hanviet_remote (
      word TEXT PRIMARY KEY,
      han TEXT,
      reading TEXT,
      fetched_at INTEGER NOT NULL
    ) WITHOUT ROWID;
  `,
  // Version 18 — Vietnamese senses from the bundled dictionary (`hanviet.mean`), per-kanji
  // Hán Việt derived from its compound entries (`hanviet_kanji`), and the same sense cached
  // with Mazii API answers (`hanviet_remote.mean`).
  `
    ALTER TABLE hanviet ADD COLUMN mean TEXT;
    ALTER TABLE hanviet_remote ADD COLUMN mean TEXT;
    CREATE TABLE hanviet_kanji (
      kanji TEXT PRIMARY KEY,
      han TEXT,
      votes INTEGER NOT NULL
    ) WITHOUT ROWID;
  `,
]

/** Logout: wipe every cached row but keep the schema. */
export const CLEAR_ALL_DATA_SQL = `
  UPDATE sync SET
    assignments_updated_after = '',
    study_materials_updated_after = '',
    subjects_updated_after = '',
    voice_actors_updated_after = ''
  ;
  DELETE FROM assignments;
  DELETE FROM pending_progress;
  DELETE FROM study_materials;
  DELETE FROM user;
  DELETE FROM pending_study_materials;
  DELETE FROM subject_progress;
  DELETE FROM error_log;
  DELETE FROM level_progressions;
  DELETE FROM subjects;
  DELETE FROM voice_actors;
  DELETE FROM audio_urls;
  DELETE FROM review_stats;
  `

/** Pull-to-refresh: drop cached data so it is re-downloaded, keep the login. */
export const FULL_SYNC_SQL = `
  UPDATE sync
    SET assignments_updated_after = '',
        subjects_updated_after = '',
        voice_actors_updated_after = '',
        study_materials_updated_after = '',
        review_stats_updated_after = '';
  DELETE FROM assignments;
  DELETE FROM subjects;
  DELETE FROM subject_progress;
  DELETE FROM voice_actors;
  DELETE FROM study_materials;
  DELETE FROM review_stats;
  `

export interface MigrationDatabase {
  exec(sql: string): unknown
}

/**
 * Apply outstanding migrations. `currentVersion` 0 means a brand-new database,
 * which starts at INITIAL_SCHEMA_VERSION (the last squashed schema) — the same
 * jump the original makes.
 */
export function migrate(
  db: MigrationDatabase,
  currentVersion: number,
  targetVersion: number = SCHEMA_VERSION,
): number {
  let version = currentVersion === 0 ? INITIAL_SCHEMA_VERSION : currentVersion
  if (version >= targetVersion) {
    return version
  }

  for (let next = version + 1; next <= targetVersion; next++) {
    const sql = MIGRATIONS[next - INITIAL_SCHEMA_VERSION - 1]
    if (sql === undefined) {
      throw new Error(`missing migration for schema version ${next}`)
    }
    if (sql.trim() !== '') {
      db.exec(sql)
    }
    version = next
  }

  return version
}
