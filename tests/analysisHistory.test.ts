import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ANALYSIS_HISTORY_STORAGE_KEY,
  deleteAnalysisHistoryRecord,
  loadAnalysisHistory,
  saveAnalysisHistoryRecord,
  type StorageLike,
} from '../src/features/analysis/services/analysisHistory.ts'
import type { ImpactAnalysisResult } from '../src/features/analysis/types/github.ts'

function createMemoryStorage(initial?: Record<string, string>): StorageLike {
  const store = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

function makeSampleResult(
  overrides?: Partial<ImpactAnalysisResult>,
): ImpactAnalysisResult {
  return {
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    headSha: 'ae45fb212345',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/PullRequestFiles.tsx',
        status: 'modified',
        analyzed: true,
        exports: [{ name: 'PullRequestFiles', kind: 'named' }],
        imports: [],
      },
    ],
    impactedFiles: [
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        dependencyType: 'direct',
        depth: 1,
        minDepth: 1,
        maxDepth: 1,
        verificationStatus: 'direct_verified',
        dependsOn: ['src/features/analysis/components/PullRequestFiles.tsx'],
        relationshipCount: 1,
      },
    ],
    dependencyRelationships: [],
    analysisSummary: {
      totalChangedFiles: 1,
      analyzedChangedTsFiles: 1,
      directlyDependentFilesCount: 1,
      totalImpactedFilesCount: 1,
      totalDependencyRelationships: 1,
      analyzedRepositoryTsFiles: 23,
    },
    warnings: [],
    aiAnalysis: {
      status: 'completed',
      provider: 'openai',
      model: 'gpt-4o-mini',
      summary: 'No significant behavioral risk identified from the available evidence.',
      risks: [],
      regressionTests: [],
    },
    ...overrides,
  }
}

test('saves, loads, and deletes completed analysis records in localStorage', () => {
  const storage = createMemoryStorage()
  assert.deepEqual(loadAnalysisHistory(storage), [])

  const first = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 2,
      pullTitle: 'Add pull request files viewer',
      result: makeSampleResult(),
      analyzedAt: '2026-12-21T10:00:00.000Z',
    },
    storage,
  )

  assert.equal(first.persisted, true)
  assert.equal(first.records.length, 1)
  assert.equal(first.savedRecord.status, 'completed')

  const loaded = loadAnalysisHistory(storage)
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].pullTitle, 'Add pull request files viewer')
  assert.equal(loaded[0].result.headSha, 'ae45fb212345')

  const afterDelete = deleteAnalysisHistoryRecord(first.savedRecord.id, storage)
  assert.equal(afterDelete.persisted, true)
  assert.equal(afterDelete.records.length, 0)
  assert.deepEqual(loadAnalysisHistory(storage), [])
})

test('deduplicates re-saved analyses for the same repository, PR, and headSha', () => {
  const storage = createMemoryStorage()

  const first = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 2,
      pullTitle: 'Add pull request files viewer',
      result: makeSampleResult({ headSha: 'abc1111' }),
      analyzedAt: '2026-12-21T10:00:00.000Z',
    },
    storage,
  )

  const duplicate = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 2,
      pullTitle: 'Add pull request files viewer',
      result: makeSampleResult({ headSha: 'abc1111' }),
      analyzedAt: '2026-12-21T10:05:00.000Z',
    },
    storage,
  )

  assert.equal(duplicate.records.length, 1)
  assert.equal(duplicate.savedRecord.id, first.savedRecord.id)
  assert.equal(duplicate.savedRecord.analyzedAt, '2026-12-21T10:05:00.000Z')

  // New commit SHA on the same PR creates a distinct history record
  const newCommit = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 2,
      pullTitle: 'Add pull request files viewer',
      result: makeSampleResult({ headSha: 'def2222' }),
      analyzedAt: '2026-12-21T11:00:00.000Z',
    },
    storage,
  )

  assert.equal(newCommit.records.length, 2)
  assert.equal(newCommit.records[0].headSha, 'def2222')
})

test('marks static-only analyses accurately when AI analysis was unavailable or errored', () => {
  const storage = createMemoryStorage()
  const saved = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 3,
      pullTitle: 'Refactor layout spacing',
      result: makeSampleResult({
        pullNumber: 3,
        headSha: 'ccc3333',
        aiAnalysis: {
          status: 'error',
          summary: '',
          risks: [],
          regressionTests: [],
          errorCode: 'AI_INVALID_RESPONSE',
        },
      }),
    },
    storage,
  )

  assert.equal(saved.savedRecord.status, 'completed_static_only')
})

test('handles malformed JSON, invalid records, and unavailable storage gracefully', () => {
  // Corrupt JSON
  const corruptStorage = createMemoryStorage({
    [ANALYSIS_HISTORY_STORAGE_KEY]: '{not valid json',
  })
  assert.deepEqual(loadAnalysisHistory(corruptStorage), [])

  // Mixed valid and malformed entries
  const validRecord = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 5,
      pullTitle: 'Valid PR',
      result: makeSampleResult({ pullNumber: 5, headSha: 'eee5555' }),
    },
    createMemoryStorage(),
  ).savedRecord

  const mixedStorage = createMemoryStorage({
    [ANALYSIS_HISTORY_STORAGE_KEY]: JSON.stringify([
      { broken: true },
      null,
      'bad',
      validRecord,
    ]),
  })
  const loaded = loadAnalysisHistory(mixedStorage)
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, validRecord.id)

  // Throwing / unavailable storage (e.g. Safari private mode / QuotaExceededError)
  const throwingStorage: StorageLike = {
    getItem: () => {
      throw new Error('SecurityError')
    },
    setItem: () => {
      throw new Error('QuotaExceededError')
    },
  }
  assert.deepEqual(loadAnalysisHistory(throwingStorage), [])
  const saveResult = saveAnalysisHistoryRecord(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 6,
      pullTitle: 'Offline save',
      result: makeSampleResult({ pullNumber: 6, headSha: 'fff6666' }),
    },
    throwingStorage,
  )
  assert.equal(saveResult.persisted, false)
  assert.equal(saveResult.records.length, 1)
})
