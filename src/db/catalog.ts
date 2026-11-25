// Persistent local cache, using the schema ported from LocalCachingClient.swift
// (subjects/assignments/study_materials/user/sync). Rows keep a JSON payload in the
// `pb` column — the iOS build stores protobuf there; JSON is the documented deviation.
import { DatabaseSync, type Database } from './sqlite.js'
import { migrate, SCHEMA_VERSION } from './migrations.js'
import type { ParsedSubject } from '../api/parse.js'
import type { Assignment } from '../api/parse.js'
import type { StudyMaterial } from '../api/parse.js'

export interface SyncMarkers {
  assignmentsUpdatedAfter: string
  studyMaterialsUpdatedAfter: string
  subjectsUpdatedAfter: string
  voiceActorsUpdatedAfter: string
  reviewStatsUpdatedAfter: string
}

export const EMPTY_MARKERS: SyncMarkers = {
  assignmentsUpdatedAfter: '',
  studyMaterialsUpdatedAfter: '',
  subjectsUpdatedAfter: '',
  voiceActorsUpdatedAfter: '',
  reviewStatsUpdatedAfter: '',
}

export interface CatalogSnapshot {
  subjects: ParsedSubject[]
  assignments: Assignment[]
  studyMaterials: StudyMaterial[]
  user?: unknown
  markers: SyncMarkers
  schemaVersion: number
}

function parseJson<T>(value: unknown): T | undefined {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return undefined
    }
  }
  if (value instanceof Uint8Array) {
    try {
      return JSON.parse(new TextDecoder().decode(value)) as T
    } catch {
      return undefined
    }
  }
  return undefined
}

export class CatalogStore {
  readonly db: Database

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL')
    // WAL + NORMAL skips an fsync per commit; bulk syncs wrap their writes in one
    // transaction, so a full catalogue download costs a single flush instead of one
    // per row (that difference was 87s vs <1s for 9000 subjects).
    this.db.exec('PRAGMA synchronous = NORMAL')
    this.db.exec('PRAGMA foreign_keys = ON')
    migrate(this.db, this.userVersion())
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  }

  /** Runs `work` inside one transaction: one fsync for the whole batch. */
  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private userVersion(): number {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined
    return Number(row?.user_version ?? 0)
  }

  close(): void {
    this.db.close()
  }

  load(): CatalogSnapshot {
    const subjects = this.db
      .prepare('SELECT pb FROM subjects')
      .all()
      .map((row) => parseJson<ParsedSubject>((row as { pb: unknown }).pb))
      .filter((subject): subject is ParsedSubject => subject !== undefined)

    const assignments = this.db
      .prepare('SELECT pb FROM assignments')
      .all()
      .map((row) => parseJson<Assignment>((row as { pb: unknown }).pb))
      .filter((assignment): assignment is Assignment => assignment !== undefined)

    const studyMaterials = this.db
      .prepare('SELECT pb FROM study_materials')
      .all()
      .map((row) => parseJson<StudyMaterial>((row as { pb: unknown }).pb))
      .filter((material): material is StudyMaterial => material !== undefined)

    const userRow = this.db.prepare('SELECT pb FROM user WHERE id = 0').get() as
      | { pb: unknown }
      | undefined
    const syncRow = this.db
      .prepare(
        `SELECT assignments_updated_after, study_materials_updated_after,
                subjects_updated_after, voice_actors_updated_after,
                review_stats_updated_after
           FROM sync LIMIT 1`,
      )
      .get() as Record<string, string | null> | undefined

    return {
      subjects,
      assignments,
      studyMaterials,
      user: userRow === undefined ? undefined : parseJson<unknown>(userRow.pb),
      markers: {
        assignmentsUpdatedAfter: syncRow?.assignments_updated_after ?? '',
        studyMaterialsUpdatedAfter: syncRow?.study_materials_updated_after ?? '',
        subjectsUpdatedAfter: syncRow?.subjects_updated_after ?? '',
        voiceActorsUpdatedAfter: syncRow?.voice_actors_updated_after ?? '',
        reviewStatsUpdatedAfter: syncRow?.review_stats_updated_after ?? '',
      },
      schemaVersion: this.userVersion(),
    }
  }

  saveSubjects(subjects: ParsedSubject[]): void {
    const statement = this.db.prepare(
      'INSERT INTO subjects (id, japanese, level, type, pb) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT(id) DO UPDATE SET japanese = excluded.japanese, level = excluded.level, ' +
        'type = excluded.type, pb = excluded.pb',
    )
    if (subjects.length === 0) {
      return
    }
    this.transaction(() => {
      for (const subject of subjects) {
        statement.run(
          subject.id,
          subject.japanese,
          subject.level,
          subject.objectType,
          JSON.stringify(subject),
        )
      }
    })
  }

  saveAssignments(assignments: Assignment[]): void {
    const statement = this.db.prepare(
      'INSERT INTO assignments (id, subject_id, pb) VALUES (?, ?, ?) ' +
        'ON CONFLICT(id) DO UPDATE SET subject_id = excluded.subject_id, pb = excluded.pb',
    )
    if (assignments.length === 0) {
      return
    }
    this.transaction(() => {
      for (const assignment of assignments) {
        statement.run(assignment.id, assignment.subjectId, JSON.stringify(assignment))
      }
    })
  }

  deleteAssignments(ids: number[]): void {
    const statement = this.db.prepare('DELETE FROM assignments WHERE id = ?')
    if (ids.length === 0) {
      return
    }
    this.transaction(() => {
      for (const id of ids) {
        statement.run(id)
      }
    })
  }

  saveStudyMaterials(materials: StudyMaterial[]): void {
    const statement = this.db.prepare(
      'INSERT INTO study_materials (id, pb) VALUES (?, ?) ' +
        'ON CONFLICT(id) DO UPDATE SET pb = excluded.pb',
    )
    if (materials.length === 0) {
      return
    }
    this.transaction(() => {
      for (const material of materials) {
        statement.run(material.id, JSON.stringify(material))
      }
    })
  }

  saveUser(user: unknown): void {
    this.db
      .prepare(
        'INSERT INTO user (id, pb) VALUES (0, ?) ON CONFLICT(id) DO UPDATE SET pb = excluded.pb',
      )
      .run(JSON.stringify(user))
  }

  saveMarkers(markers: SyncMarkers): void {
    this.db
      .prepare(
        `UPDATE sync SET assignments_updated_after = ?, study_materials_updated_after = ?,
                        subjects_updated_after = ?, voice_actors_updated_after = ?,
                        review_stats_updated_after = ?`,
      )
      .run(
        markers.assignmentsUpdatedAfter,
        markers.studyMaterialsUpdatedAfter,
        markers.subjectsUpdatedAfter,
        markers.voiceActorsUpdatedAfter,
        markers.reviewStatsUpdatedAfter,
      )
  }

  /** Logout (CLEAR_ALL_DATA_SQL) or pull-to-refresh (FULL_SYNC_SQL), kept in one place. */
  clearAll(): void {
    this.db.exec(CLEAR_ALL_DATA)
  }

  clearCatalogue(): void {
    this.db.exec(FULL_SYNC)
  }
}

// Same statements as LocalCachingClient.swift (empty literals use '' here, see migrations).
const CLEAR_ALL_DATA = `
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

const FULL_SYNC = `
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
