import assert from 'node:assert/strict'
import test from 'node:test'
import {
  executeAbortableRequest,
  isAbortedRequest,
} from '../src/features/analysis/services/asyncRequest.ts'

class MockApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'GitHubApiError'
    this.status = status
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('ignores non-AbortError rejection when the request AbortController is already aborted', async () => {
  const controller = new AbortController()
  const deferred = createDeferred<string[]>()

  let successCalled = false
  let errorCalled = false

  const execution = executeAbortableRequest({
    signal: controller.signal,
    request: () => deferred.promise,
    fallbackErrorMessage: 'Failed to load pull requests from GitHub.',
    onSuccess: () => {
      successCalled = true
    },
    onError: () => {
      errorCalled = true
    },
  })

  controller.abort()
  assert.equal(
    isAbortedRequest(controller.signal, new MockApiError('HTTP 500', 500)),
    true,
  )
  assert.equal(
    isAbortedRequest(
      new AbortController().signal,
      new DOMException('Aborted', 'AbortError'),
    ),
    true,
  )

  deferred.reject(new MockApiError('GitHub API error (HTTP 500).', 500))
  await execution

  assert.equal(successCalled, false)
  assert.equal(errorCalled, false)
})

test('updates error and loading state cleanly when an active request genuinely fails', async () => {
  const controller = new AbortController()
  const state = {
    pullRequests: ['stale-pr'] as string[],
    isLoadingPrs: true,
    hasLoadedPrs: true,
    prError: null as string | null,
  }

  await executeAbortableRequest({
    signal: controller.signal,
    request: async () => {
      throw new MockApiError('Failed to load pull requests (HTTP 502).', 502)
    },
    fallbackErrorMessage: 'Failed to load pull requests from GitHub.',
    onSuccess: (items: string[]) => {
      state.pullRequests = items
      state.prError = null
      state.hasLoadedPrs = true
      state.isLoadingPrs = false
    },
    onError: (message) => {
      state.pullRequests = []
      state.prError = message
      state.hasLoadedPrs = false
      state.isLoadingPrs = false
    },
  })

  assert.deepEqual(state.pullRequests, [])
  assert.equal(state.prError, 'Failed to load pull requests (HTTP 502).')
  assert.equal(state.hasLoadedPrs, false)
  assert.equal(state.isLoadingPrs, false)
})

test('preserves loading and error states when switching selections while prior request rejects', async () => {
  const repoAController = new AbortController()
  const repoBController = new AbortController()
  const repoADeferred = createDeferred<string[]>()
  const repoBDeferred = createDeferred<string[]>()

  const state = {
    pullRequests: [] as string[],
    isLoadingPrs: true,
    hasLoadedPrs: false,
    prError: null as string | null,
  }

  // Start Repo A fetch
  const repoARun = executeAbortableRequest({
    signal: repoAController.signal,
    request: () => repoADeferred.promise,
    fallbackErrorMessage: 'Failed to load pull requests from GitHub.',
    onSuccess: (items) => {
      state.pullRequests = items
      state.prError = null
      state.hasLoadedPrs = true
      state.isLoadingPrs = false
    },
    onError: (message) => {
      state.pullRequests = []
      state.prError = message
      state.hasLoadedPrs = false
      state.isLoadingPrs = false
    },
  })

  assert.equal(state.isLoadingPrs, true)

  // User switches to Repo B: cleanup aborts Repo A, selection resets loading
  repoAController.abort()
  state.pullRequests = []
  state.prError = null
  state.hasLoadedPrs = false
  state.isLoadingPrs = true

  const repoBRun = executeAbortableRequest({
    signal: repoBController.signal,
    request: () => repoBDeferred.promise,
    fallbackErrorMessage: 'Failed to load pull requests from GitHub.',
    onSuccess: (items) => {
      state.pullRequests = items
      state.prError = null
      state.hasLoadedPrs = true
      state.isLoadingPrs = false
    },
    onError: (message) => {
      state.pullRequests = []
      state.prError = message
      state.hasLoadedPrs = false
      state.isLoadingPrs = false
    },
  })

  // Repo A settles late with a non-AbortError HTTP failure
  repoADeferred.reject(new MockApiError('Repo A internal error', 500))
  await repoARun

  // Repo B must remain cleanly loading with zero Repo A error leaked
  assert.equal(state.isLoadingPrs, true)
  assert.equal(state.prError, null)
  assert.equal(state.hasLoadedPrs, false)
  assert.deepEqual(state.pullRequests, [])

  // Repo B subsequently succeeds
  repoBDeferred.resolve(['PR #2: Wire PullRequestFiles'])
  await repoBRun

  assert.equal(state.isLoadingPrs, false)
  assert.equal(state.prError, null)
  assert.equal(state.hasLoadedPrs, true)
  assert.deepEqual(state.pullRequests, ['PR #2: Wire PullRequestFiles'])
})

test('protects impact analysis state on PR switch and falls back safely on empty active error', async () => {
  const analysisAController = new AbortController()
  const analysisADeferred = createDeferred<string>()

  const impactState = {
    isAnalyzing: true,
    impactResult: null as string | null,
    impactError: null as string | null,
  }

  const analysisARun = executeAbortableRequest({
    signal: analysisAController.signal,
    request: () => analysisADeferred.promise,
    fallbackErrorMessage: 'Failed to run static impact analysis.',
    onSuccess: (res) => {
      impactState.impactResult = res
      impactState.isAnalyzing = false
    },
    onError: (message) => {
      impactState.impactResult = null
      impactState.impactError = message
      impactState.isAnalyzing = false
    },
  })

  // User switches PR before PR #1 analysis finishes: resetImpactState aborts and resets
  analysisAController.abort()
  impactState.isAnalyzing = false
  impactState.impactResult = null
  impactState.impactError = null

  // Aborted PR #1 analysis rejects with a non-AbortError
  analysisADeferred.reject(new MockApiError('PR #1 backend timeout', 504))
  await analysisARun

  assert.equal(impactState.isAnalyzing, false)
  assert.equal(impactState.impactResult, null)
  assert.equal(impactState.impactError, null)

  // Active request failing with non-Error uses fallbackErrorMessage cleanly
  const filesController = new AbortController()
  const filesState = {
    isLoadingFiles: true,
    filesError: null as string | null,
  }

  await executeAbortableRequest({
    signal: filesController.signal,
    request: async () => {
      throw { unexpected: true }
    },
    fallbackErrorMessage: 'Failed to load pull request changed files.',
    onSuccess: () => {
      filesState.isLoadingFiles = false
    },
    onError: (message) => {
      filesState.filesError = message
      filesState.isLoadingFiles = false
    },
  })

  assert.equal(filesState.isLoadingFiles, false)
  assert.equal(
    filesState.filesError,
    'Failed to load pull request changed files.',
  )
})
