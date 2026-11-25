// WaniKani API v2 client, mirroring ios/WaniKaniAPI/Sources/WaniKaniAPI/APIClient.swift.
//
// Differences from the original, all deliberate:
//  - fetch + async/await instead of PromiseKit;
//  - the original speculatively fetches the first nine 1000-item pages of
//    /subjects in parallel; this port pages serially (the API allows 60 requests
//    per minute, and serial paging is what the updated_after path does anyway);
//  - protobufs are replaced by plain objects (the local cache column stays BLOB
//    and holds JSON until a protobuf codec is needed).
import type { Assignment, ParsedSubject, StudyMaterial, User } from './parse.js'
import { parseAssignment, parseSubject, parseUser } from './parse.js'
import type { CreateReviewBody, Progress, StartAssignmentBody } from './progress.js'
import { createReviewBody, startAssignmentBody } from './progress.js'
import type {
  AssignmentResource,
  PaginatedResponse,
  SingleResponse,
  StudyMaterialResource,
  SubjectResource,
  UserWire,
} from './types.js'

export const DEFAULT_BASE_URL = 'https://api.wanikani.com/v2'

/** WaniKani allows 60 requests per minute per token. */
export const RATE_LIMIT_PER_MINUTE = 60

export class WaniKaniApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
    readonly body: string,
  ) {
    super(message)
    this.name = 'WaniKaniApiError'
  }
}

export interface ClientOptions {
  token: string
  baseUrl?: string
  /** Injectable for tests. Defaults to the global fetch. */
  fetchImpl?: typeof fetch
  /** The original sends `Token token=<key>`; WaniKani also accepts `Bearer <key>`. */
  authScheme?: 'token' | 'bearer'
}

export interface PagedResult<T> {
  data: T[]
  /** Newest `data_updated_at` of the fetched pages, for the next incremental sync. */
  updatedAt: string
}

export class WaniKaniClient {
  private readonly token: string
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly authScheme: 'token' | 'bearer'

  constructor(options: ClientOptions) {
    if (options.token.trim() === '') {
      throw new Error('an API token is required')
    }
    this.token = options.token
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.authScheme = options.authScheme ?? 'token'
  }

  private authorizationHeader(): string {
    return this.authScheme === 'token' ? `Token token=${this.token}` : `Bearer ${this.token}`
  }

  private async request<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await this.fetchImpl(url, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: this.authorizationHeader(),
        Accept: 'application/json',
        ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: init?.body,
    })

    const body = await response.text()
    if (!response.ok) {
      throw new WaniKaniApiError(
        `WaniKani request failed with ${response.status} ${response.statusText}`,
        response.status,
        url,
        body,
      )
    }

    // Some endpoints (POST /reviews) answer with an empty body we ignore.
    if (body.trim() === '') {
      return undefined as T
    }

    try {
      return JSON.parse(body) as T
    } catch (error) {
      throw new WaniKaniApiError(
        `WaniKani returned invalid JSON: ${(error as Error).message}`,
        response.status,
        url,
        body,
      )
    }
  }

  private url(path: string, query: Record<string, string | undefined> = {}): string {
    const url = new URL(`${this.baseUrl}${path}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') {
        url.searchParams.append(key, value)
      }
    }
    return url.toString()
  }

  /** Walks `pages.next_url` to the end, like the original `pagedQuery`. */
  private async pagedQuery<T>(
    url: string,
    onPage?: (fetched: number, total: number) => void,
  ): Promise<PagedResult<T>> {
    const data: T[] = []
    let nextUrl: string | null = url
    let updatedAt = ''

    while (nextUrl !== null) {
      const page: PaginatedResponse<T> = await this.request<PaginatedResponse<T>>(nextUrl)
      data.push(...page.data)
      onPage?.(data.length, page.total_count ?? data.length)
      if (page.data_updated_at !== null && page.data_updated_at > updatedAt) {
        updatedAt = page.data_updated_at
      }
      nextUrl = page.pages?.next_url ?? null
    }

    return { data, updatedAt }
  }

  async user(): Promise<User> {
    const response = await this.request<SingleResponse<UserWire>>(this.url('/user'))
    return parseUser(response.data)
  }

  async subjects(
    updatedAfter = '',
    onPage?: (fetched: number, total: number) => void,
  ): Promise<{ subjects: ParsedSubject[]; updatedAt: string }> {
    const result = await this.pagedQuery<SubjectResource>(
      this.url('/subjects', { hidden: 'false', updated_after: updatedAfter }),
      onPage,
    )

    const subjects: ParsedSubject[] = []
    const seenIds = new Set<number>()
    for (const resource of result.data) {
      // The API can repeat a subject across pages while a sync is running.
      if (seenIds.has(resource.id)) {
        continue
      }
      seenIds.add(resource.id)
      subjects.push(parseSubject(resource))
    }

    return { subjects, updatedAt: result.updatedAt === '' ? updatedAfter : result.updatedAt }
  }

  async assignments(
    updatedAfter = '',
    onPage?: (fetched: number, total: number) => void,
  ): Promise<{ assignments: Assignment[]; updatedAt: string }> {
    const result = await this.pagedQuery<AssignmentResource>(
      this.url('/assignments', { updated_after: updatedAfter }),
      onPage,
    )

    const assignments: Assignment[] = []
    for (const resource of result.data) {
      const assignment = parseAssignment(resource)
      if (assignment !== undefined) {
        assignments.push(assignment)
      }
    }

    return { assignments, updatedAt: result.updatedAt === '' ? updatedAfter : result.updatedAt }
  }

  async studyMaterials(
    updatedAfter = '',
    onPage?: (fetched: number, total: number) => void,
  ): Promise<{ studyMaterials: StudyMaterial[]; updatedAt: string }> {
    const result = await this.pagedQuery<StudyMaterialResource>(
      this.url('/study_materials', { updated_after: updatedAfter }),
      onPage,
    )

    const studyMaterials = result.data.map((resource) => ({
      id: resource.id,
      subjectId: resource.data.subject_id,
      meaningNote: resource.data.meaning_note ?? undefined,
      readingNote: resource.data.reading_note ?? undefined,
      meaningSynonyms: resource.data.meaning_synonyms ?? [],
      hidden: resource.data.hidden ?? false,
    }))

    return {
      studyMaterials,
      updatedAt: result.updatedAt === '' ? updatedAfter : result.updatedAt,
    }
  }

  /**
   * PUT /study_materials/{id} (existing note) or POST /study_materials (first note).
   * iOS writes through `LocalCachingClient` the same two endpoints.
   */
  async saveStudyMaterial(material: {
    id?: number
    subjectId: number
    meaningNote?: string
    meaningSynonyms?: string[]
  }): Promise<StudyMaterial> {
    const payload = {
      study_material: {
        subject_id: material.subjectId,
        meaning_note: material.meaningNote ?? null,
        meaning_synonyms: material.meaningSynonyms ?? [],
      },
    }

    const resource = await this.request<{
      id: number
      data: {
        subject_id: number
        meaning_note?: string | null
        reading_note?: string | null
        meaning_synonyms?: string[] | null
        hidden?: boolean
      }
    }>(material.id === undefined ? '/study_materials' : `/study_materials/${material.id}`, {
      method: material.id === undefined ? 'POST' : 'PUT',
      body: JSON.stringify(payload),
    })

    return {
      id: resource.id,
      subjectId: resource.data.subject_id,
      meaningNote: resource.data.meaning_note ?? undefined,
      readingNote: resource.data.reading_note ?? undefined,
      meaningSynonyms: resource.data.meaning_synonyms ?? [],
      hidden: resource.data.hidden ?? false,
    }
  }

  /** PUT /assignments/{id}/start — a lesson was started. */
  async startAssignment(assignmentId: number, body: StartAssignmentBody): Promise<void> {
    await this.request(
      this.url(`/assignments/${assignmentId}/start`),
      { method: 'PUT', body: JSON.stringify(body) },
    )
  }

  /** POST /reviews — a review item was answered. */
  async createReview(body: CreateReviewBody): Promise<void> {
    await this.request(this.url('/reviews'), { method: 'POST', body: JSON.stringify(body) })
  }

  /** Port of `sendProgress`: lessons start the assignment, reviews create a review. */
  async sendProgress(progress: Progress, nowMilliseconds: number = Date.now()): Promise<void> {
    if (progress.isLesson) {
      await this.startAssignment(progress.assignmentId, startAssignmentBody(progress, nowMilliseconds))
      return
    }
    await this.createReview(createReviewBody(progress, nowMilliseconds))
  }
}
