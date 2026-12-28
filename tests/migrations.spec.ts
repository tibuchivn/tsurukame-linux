// Schema parity tests: the SQL is copied from LocalCachingClient.swift, so these
// assert the shape the ported queries will rely on (16 tables, 6 indexes, the
// two later ALTERs, and the v13 de-duplication behaviour).
import { describe, expect, it } from 'vitest'

import {
  CLEAR_ALL_DATA_SQL,
  FULL_SYNC_SQL,
  INITIAL_SCHEMA_VERSION,
  SCHEMA_VERSION,
  migrate,
} from '../src/db/migrations.js'
import { DatabaseSync, type Database } from '../src/db/sqlite.js'

function freshDb(): Database {
  const db = new DatabaseSync(':memory:')
  migrate(db, 0)
  return db
}

function tableNames(db: Database): string[] {
  return db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all()
    .map((row) => String((row as { name: string }).name))
}

function indexNames(db: Database): string[] {
  return db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all()
    .map((row) => String((row as { name: string }).name))
}

function columns(db: Database, table: string): string[] {
  return db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((row) => String((row as { name: string }).name))
}

describe('local cache schema', () => {
  it('creates every table the original has', () => {
    const db = freshDb()
    expect(tableNames(db)).toEqual([
      'assignments',
      'audio_urls',
      'error_log',
      'hanviet',
      'hanviet_kanji',
      'hanviet_meta',
      'hanviet_remote',
      'level_progressions',
      'pending_progress',
      'pending_study_materials',
      'review_mistakes',
      'review_stats',
      'study_materials',
      'subject_progress',
      'subjects',
      'sync',
      'user',
      'voice_actors',
    ])
    db.close()
  })

  it('creates the six indexes', () => {
    const db = freshDb()
    expect(indexNames(db)).toEqual([
      'idx_audio_url_by_level',
      'idx_japanese',
      'idx_level',
      'idx_mistake_at',
      'idx_stat_subject_id',
      'idx_subject_id',
    ])
    db.close()
  })

  it('applies the v11 and v12 column additions', () => {
    const db = freshDb()
    expect(columns(db, 'subject_progress')).toContain('last_mistake_time')
    expect(columns(db, 'sync')).toContain('review_stats_updated_after')
    db.close()
  })

  it('starts a fresh database at the squashed version and reaches SCHEMA_VERSION', () => {
    const db = new DatabaseSync(':memory:')
    expect(migrate(db, 0)).toBe(SCHEMA_VERSION)
    expect(SCHEMA_VERSION).toBe(18)
    expect(INITIAL_SCHEMA_VERSION).toBe(8)
    // Idempotent: re-running from the current version changes nothing.
    expect(migrate(db, SCHEMA_VERSION)).toBe(SCHEMA_VERSION)
    db.close()
  })

  it('v13 keeps only the newest assignment per subject', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db, 0, 12)
    db.exec(`
      INSERT INTO assignments (id, subject_id, pb) VALUES (10, 500, NULL);
      INSERT INTO assignments (id, subject_id, pb) VALUES (11, 500, NULL);
      INSERT INTO assignments (id, subject_id, pb) VALUES (12, 501, NULL);
    `)
    migrate(db, 12)
    const ids = db
      .prepare('SELECT id FROM assignments ORDER BY id')
      .all()
      .map((row) => Number((row as { id: number }).id))
    expect(ids).toEqual([11, 12])
    db.close()
  })

  it('v14 clears the subjects sync marker', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db, 0, 13)
    db.exec(`UPDATE sync SET subjects_updated_after = '2026-01-01T00:00:00Z'`)
    migrate(db, 13)
    const row = db.prepare('SELECT subjects_updated_after FROM sync').get() as {
      subjects_updated_after: string
    }
    expect(row.subjects_updated_after).toBe('')
    db.close()
  })

  it('logout and full-sync statements run on the migrated schema', () => {
    const db = freshDb()
    db.exec(`
      INSERT INTO assignments (id, subject_id, pb) VALUES (1, 2, NULL);
      INSERT INTO subjects (id, japanese, level, type, pb) VALUES (2, '日', 1, 1, NULL);
      INSERT INTO review_stats (id, subject_id, pb) VALUES (3, 2, NULL);
      INSERT INTO sync (assignments_updated_after, study_materials_updated_after,
                        subjects_updated_after, voice_actors_updated_after,
                        review_stats_updated_after)
        VALUES ('a', 'b', 'c', 'd', 'e');
    `)

    db.exec(FULL_SYNC_SQL)
    expect(db.prepare('SELECT COUNT(*) AS n FROM assignments').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM subjects').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT review_stats_updated_after AS v FROM sync').get()).toEqual({ v: '' })

    db.exec(`
      INSERT INTO assignments (id, subject_id, pb) VALUES (1, 2, NULL);
      INSERT INTO study_materials (id, pb) VALUES (9, NULL);
    `)
    db.exec(CLEAR_ALL_DATA_SQL)
    expect(db.prepare('SELECT COUNT(*) AS n FROM assignments').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM study_materials').get()).toEqual({ n: 0 })
    db.close()
  })
})
