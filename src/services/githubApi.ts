import type {
  ApiErrorPayload,
  AppSettingsResponse,
  GitHubPullRequest,
  GitHubPullRequestFile,
  GitHubPullRequestFilesResponse,
  GitHubPullRequestsResponse,
  GitHubRepositoriesResponse,
  GitHubRepository,
  ImpactAnalysisResult,
} from '../features/analysis/types/github.ts'

const DEFAULT_API_BASE_URL = 'http://localhost:5001'

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL?.trim() || DEFAULT_API_BASE_URL
).replace(/\/+$/, '')

export class GitHubApiError extends Error {
  readonly status?: number
  readonly code?: string

  constructor(message: string, status?: number, code?: string) {
    super(message)
    this.name = 'GitHubApiError'
    this.status = status
    this.code = code
  }
}

async function requestGitHubJson<T>(
  path: string,
  fallbackErrorMessage: string,
  signal?: AbortSignal,
  method: 'GET' | 'POST' = 'GET',
): Promise<T> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
      },
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }

    throw new GitHubApiError(
      `Unable to reach the ChangeLens API at ${API_BASE_URL}. Confirm the backend server is running.`,
    )
  }

  if (!response.ok) {
    let errorBody: ApiErrorPayload | null = null
    try {
      errorBody = (await response.json()) as ApiErrorPayload
    } catch {
      // Ignore non-JSON error responses and fall back to HTTP status message.
    }

    const message =
      errorBody?.message?.trim() ||
      `${fallbackErrorMessage} (HTTP ${response.status}).`

    throw new GitHubApiError(message, response.status, errorBody?.error)
  }

  return (await response.json()) as T
}

/**
 * Fetches repositories accessible to the configured backend GitHub App
 * installation. All GitHub credentials remain on the backend.
 */
export async function fetchGitHubRepositories(
  signal?: AbortSignal,
): Promise<GitHubRepository[]> {
  const data = await requestGitHubJson<Partial<GitHubRepositoriesResponse>>(
    '/api/github/repositories',
    'Failed to load repositories',
    signal,
  )

  if (!Array.isArray(data.repositories)) {
    throw new GitHubApiError(
      'Received an invalid repository payload from the backend.',
    )
  }

  return data.repositories
}

/**
 * Fetches open Pull Requests for a repository from the backend GitHub API.
 */
export async function fetchRepositoryPullRequests(
  owner: string,
  repo: string,
  signal?: AbortSignal,
): Promise<GitHubPullRequest[]> {
  const encodedOwner = encodeURIComponent(owner)
  const encodedRepo = encodeURIComponent(repo)

  const data = await requestGitHubJson<Partial<GitHubPullRequestsResponse>>(
    `/api/github/repositories/${encodedOwner}/${encodedRepo}/pulls`,
    'Failed to load pull requests',
    signal,
  )

  if (!Array.isArray(data.pull_requests)) {
    throw new GitHubApiError(
      'Received an invalid pull requests payload from the backend.',
    )
  }

  return data.pull_requests
}

/**
 * Fetches changed files and diff patches for a specific Pull Request.
 */
export async function fetchRepositoryPullRequestFiles(
  owner: string,
  repo: string,
  pullNumber: number,
  signal?: AbortSignal,
): Promise<GitHubPullRequestFile[]> {
  const encodedOwner = encodeURIComponent(owner)
  const encodedRepo = encodeURIComponent(repo)

  const data = await requestGitHubJson<Partial<GitHubPullRequestFilesResponse>>(
    `/api/github/repositories/${encodedOwner}/${encodedRepo}/pulls/${pullNumber}/files`,
    'Failed to load pull request changed files',
    signal,
  )

  if (!Array.isArray(data.files)) {
    throw new GitHubApiError(
      'Received an invalid pull request files payload from the backend.',
    )
  }

  return data.files
}

/**
 * Runs static TypeScript impact analysis on the backend for the selected
 * repository and Pull Request.
 */
export async function analyzePullRequestImpact(
  owner: string,
  repo: string,
  pullNumber: number,
  signal?: AbortSignal,
): Promise<ImpactAnalysisResult> {
  const encodedOwner = encodeURIComponent(owner)
  const encodedRepo = encodeURIComponent(repo)

  const data = await requestGitHubJson<Partial<ImpactAnalysisResult>>(
    `/api/github/repositories/${encodedOwner}/${encodedRepo}/pulls/${pullNumber}/impact`,
    'Failed to run static impact analysis',
    signal,
    'POST',
  )

  if (
    !data.analysisSummary ||
    !Array.isArray(data.changedFiles) ||
    !Array.isArray(data.impactedFiles) ||
    !Array.isArray(data.dependencyRelationships)
  ) {
    throw new GitHubApiError(
      'Received an invalid impact analysis payload from the backend.',
    )
  }

  return data as ImpactAnalysisResult
}

/**
 * Fetches safe, non-sensitive backend application and AI configuration metadata.
 */
export async function fetchAppSettings(
  signal?: AbortSignal,
): Promise<AppSettingsResponse> {
  const data = await requestGitHubJson<Partial<AppSettingsResponse>>(
    '/api/settings',
    'Failed to load application settings',
    signal,
  )

  if (!data.app || !data.ai) {
    throw new GitHubApiError(
      'Received an invalid settings payload from the backend.',
    )
  }

  return data as AppSettingsResponse
}
