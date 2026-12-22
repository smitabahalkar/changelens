import type { ImpactAnalysisResult } from '../types/github.ts'

export const ANALYSIS_HISTORY_STORAGE_KEY = 'changelens:analysis-history:v1'
export const MAX_SAVED_ANALYSIS_RECORDS = 50

export type SavedAnalysisStatus = 'completed' | 'completed_static_only'

export interface SavedAnalysisRecord {
  id: string
  repository: string
  pullNumber: number
  pullTitle: string
  headSha: string
  analyzedAt: string
  status: SavedAnalysisStatus
  result: ImpactAnalysisResult
}

export interface SaveAnalysisInput {
  repository: string
  pullNumber: number
  pullTitle: string
  result: ImpactAnalysisResult
  analyzedAt?: string
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function getBrowserLocalStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null
    }
    return window.localStorage
  } catch {
    return null
  }
}

export function deriveSavedAnalysisStatus(
  result: ImpactAnalysisResult,
): SavedAnalysisStatus {
  if (!result.aiAnalysis || result.aiAnalysis.status === 'completed') {
    return 'completed'
  }
  return 'completed_static_only'
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidImpactResult(value: unknown): value is ImpactAnalysisResult {
  if (!isObjectRecord(value)) return false
  return (
    typeof value.repository === 'string' &&
    typeof value.pullNumber === 'number' &&
    Number.isFinite(value.pullNumber) &&
    typeof value.headSha === 'string' &&
    Array.isArray(value.changedFiles) &&
    Array.isArray(value.impactedFiles) &&
    Array.isArray(value.dependencyRelationships) &&
    isObjectRecord(value.analysisSummary) &&
    Array.isArray(value.warnings)
  )
}

export function isValidSavedAnalysisRecord(
  value: unknown,
): value is SavedAnalysisRecord {
  if (!isObjectRecord(value)) return false
  const validStatus =
    value.status === 'completed' || value.status === 'completed_static_only'
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.repository === 'string' &&
    value.repository.trim().length > 0 &&
    typeof value.pullNumber === 'number' &&
    Number.isFinite(value.pullNumber) &&
    typeof value.pullTitle === 'string' &&
    typeof value.headSha === 'string' &&
    typeof value.analyzedAt === 'string' &&
    !Number.isNaN(Date.parse(value.analyzedAt)) &&
    validStatus &&
    isValidImpactResult(value.result)
  )
}

function generateRecordId(
  repository: string,
  pullNumber: number,
  headSha: string,
): string {
  const shortSha = headSha.slice(0, 8) || 'head'
  const slug = repository.replace(/[^a-zA-Z0-9_-]/g, '_')
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${slug}-pr${pullNumber}-${shortSha}-${suffix}`
}

function writeHistoryList(
  records: readonly SavedAnalysisRecord[],
  storage: StorageLike | null,
): boolean {
  if (!storage) return false
  try {
    storage.setItem(ANALYSIS_HISTORY_STORAGE_KEY, JSON.stringify(records))
    return true
  } catch {
    return false
  }
}

/**
 * Loads saved analysis records from localStorage, newest first.
 * Gracefully handles unavailable storage or malformed JSON entries.
 */
export function loadAnalysisHistory(
  storage: StorageLike | null = getBrowserLocalStorage(),
): SavedAnalysisRecord[] {
  if (!storage) return []

  let raw: string | null
  try {
    raw = storage.getItem(ANALYSIS_HISTORY_STORAGE_KEY)
  } catch {
    return []
  }

  if (!raw) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }

  if (!Array.isArray(parsed)) return []

  return parsed
    .filter(isValidSavedAnalysisRecord)
    .sort(
      (a, b) =>
        Date.parse(b.analyzedAt) - Date.parse(a.analyzedAt),
    )
    .slice(0, MAX_SAVED_ANALYSIS_RECORDS)
}

/**
 * Persists a completed analysis result to localStorage.
 * Deduplicates by (repository, pullNumber, headSha) so re-analyzing the same PR
 * commit updates the existing record instead of creating duplicates.
 */
export function saveAnalysisHistoryRecord(
  input: SaveAnalysisInput,
  storage: StorageLike | null = getBrowserLocalStorage(),
): { records: SavedAnalysisRecord[]; savedRecord: SavedAnalysisRecord; persisted: boolean } {
  const existing = loadAnalysisHistory(storage)
  const headSha = input.result.headSha || ''
  const analyzedAt = input.analyzedAt ?? new Date().toISOString()
  const status = deriveSavedAnalysisStatus(input.result)

  const matchingExisting = existing.find(
    (record) =>
      record.repository === input.repository &&
      record.pullNumber === input.pullNumber &&
      record.headSha === headSha,
  )

  const savedRecord: SavedAnalysisRecord = {
    id:
      matchingExisting?.id ??
      generateRecordId(input.repository, input.pullNumber, headSha),
    repository: input.repository,
    pullNumber: input.pullNumber,
    pullTitle: input.pullTitle.trim() || `Pull Request #${input.pullNumber}`,
    headSha,
    analyzedAt,
    status,
    result: input.result,
  }

  const withoutMatch = existing.filter(
    (record) => record.id !== savedRecord.id,
  )
  const updated = [savedRecord, ...withoutMatch].slice(
    0,
    MAX_SAVED_ANALYSIS_RECORDS,
  )

  const persisted = writeHistoryList(updated, storage)
  return { records: updated, savedRecord, persisted }
}

/**
 * Deletes a single history record by ID and persists the updated list.
 */
export function deleteAnalysisHistoryRecord(
  recordId: string,
  storage: StorageLike | null = getBrowserLocalStorage(),
): { records: SavedAnalysisRecord[]; persisted: boolean } {
  const existing = loadAnalysisHistory(storage)
  const updated = existing.filter((record) => record.id !== recordId)
  const persisted = writeHistoryList(updated, storage)
  return { records: updated, persisted }
}
