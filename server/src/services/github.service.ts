import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAppAuth } from '@octokit/auth-app'
import { Octokit } from '@octokit/rest'
import {
  analyzePullRequestRisksWithAi,
  type AiAnalysisResult,
} from './aiAnalysis.service.js'
import {
  analyzeStaticImpact,
  isTypeScriptSourceFile,
  type ImpactAnalysisResult,
  type RepositorySourceFileInput,
  type StaticImpactInput,
} from './impactAnalysis.service.js'

export interface ImpactAnalysisWithAiResult extends ImpactAnalysisResult {
  aiAnalysis: AiAnalysisResult
}

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SERVER_ROOT = path.resolve(__dirname, '..', '..')

export interface GitHubRepositorySummary {
  id: number
  name: string
  full_name: string
  private: boolean
  html_url: string
  default_branch: string
}

export interface GitHubPullRequestSummary {
  number: number
  title: string
  state: string
  head_branch: string
  base_branch: string
  author: string
  changed_files: number
  additions: number
  deletions: number
  html_url: string
}

export interface GitHubPullRequestFileSummary {
  filename: string
  status: string
  additions: number
  deletions: number
  changes: number
  patch: string | null
  blob_url: string
}

export class GitHubServiceError extends Error {
  readonly statusCode: number
  readonly code: string

  constructor(statusCode: number, code: string, message: string) {
    super(message)
    this.name = 'GitHubServiceError'
    this.statusCode = statusCode
    this.code = code
  }
}

interface GitHubAppConfig {
  appId: string
  privateKey?: string
  privateKeyPath?: string
}

export function normalizePrivateKey(rawKey: string): string {
  return rawKey.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').trim()
}

export function readGitHubConfig(
  env: NodeJS.ProcessEnv = process.env,
): GitHubAppConfig {
  const appId = env.GITHUB_APP_ID?.trim()
  const rawPrivateKey = env.GITHUB_PRIVATE_KEY?.trim()
  const privateKeyPath = env.GITHUB_PRIVATE_KEY_PATH?.trim()

  const missing: string[] = []
  if (!appId) missing.push('GITHUB_APP_ID')
  if (!rawPrivateKey && !privateKeyPath) {
    missing.push('GITHUB_PRIVATE_KEY or GITHUB_PRIVATE_KEY_PATH')
  }

  if (missing.length > 0) {
    throw new GitHubServiceError(
      500,
      'GITHUB_CONFIG_MISSING',
      `Missing required GitHub environment variable(s): ${missing.join(', ')}.`,
    )
  }

  if (rawPrivateKey) {
    const normalizedKey = normalizePrivateKey(rawPrivateKey)
    if (!normalizedKey) {
      throw new GitHubServiceError(
        500,
        'GITHUB_PRIVATE_KEY_EMPTY',
        'Configured GITHUB_PRIVATE_KEY environment variable is empty.',
      )
    }

    return {
      appId: appId!,
      privateKey: normalizedKey,
    }
  }

  return {
    appId: appId!,
    privateKeyPath: privateKeyPath!,
  }
}

export async function loadPrivateKey(
  config: Pick<GitHubAppConfig, 'privateKey' | 'privateKeyPath'>,
): Promise<string> {
  if (config.privateKey) {
    return config.privateKey
  }

  const configuredPath = config.privateKeyPath
  if (!configuredPath) {
    throw new GitHubServiceError(
      500,
      'GITHUB_PRIVATE_KEY_NOT_FOUND',
      'GitHub private key is not configured.',
    )
  }

  const resolvedPath = path.isAbsolute(configuredPath)
    ? configuredPath
    : path.resolve(SERVER_ROOT, configuredPath)

  let keyContents: string
  try {
    keyContents = await readFile(resolvedPath, 'utf8')
  } catch (error) {
    const errCode =
      error instanceof Error && 'code' in error
        ? String((error as NodeJS.ErrnoException).code)
        : undefined

    if (errCode === 'ENOENT') {
      throw new GitHubServiceError(
        500,
        'GITHUB_PRIVATE_KEY_NOT_FOUND',
        'GitHub private key file was not found at the configured GITHUB_PRIVATE_KEY_PATH.',
      )
    }

    throw new GitHubServiceError(
      500,
      'GITHUB_PRIVATE_KEY_READ_FAILED',
      'Unable to read the GitHub private key file.',
    )
  }

  if (!keyContents.trim()) {
    throw new GitHubServiceError(
      500,
      'GITHUB_PRIVATE_KEY_EMPTY',
      'GitHub private key file is empty.',
    )
  }

  return keyContents
}

function toSafeGitHubApiError(error: unknown): GitHubServiceError {
  if (error instanceof GitHubServiceError) {
    return error
  }

  const status =
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
      ? (error as { status: number }).status
      : 502

  const message =
    error instanceof Error && error.message
      ? error.message
      : 'GitHub API request failed.'

  const normalizedStatus = status >= 400 && status < 600 ? status : 502

  return new GitHubServiceError(
    normalizedStatus,
    'GITHUB_API_ERROR',
    `GitHub API error: ${message}`,
  )
}

/**
 * Creates a short-lived Octokit client authenticated as the GitHub App's
 * primary installation without exposing private keys, JWTs, or tokens.
 */
async function createInstallationOctokit(): Promise<Octokit> {
  const config = readGitHubConfig()
  const privateKey = await loadPrivateKey(config)

  const auth = createAppAuth({
    appId: config.appId,
    privateKey,
  })

  const appAuthentication = await auth({ type: 'app' })
  const appOctokit = new Octokit({ auth: appAuthentication.token })

  const { data: installations } = await appOctokit.apps.listInstallations({
    per_page: 100,
  })

  if (installations.length === 0) {
    throw new GitHubServiceError(
      404,
      'GITHUB_NO_INSTALLATIONS',
      'No GitHub App installations found. Install the GitHub App on an account or organization first.',
    )
  }

  const installationId = installations[0].id
  const installationAuthentication = await auth({
    type: 'installation',
    installationId,
  })

  return new Octokit({
    auth: installationAuthentication.token,
  })
}

/**
 * Retrieves repositories accessible to the configured GitHub App installation.
 */
export async function getInstallationRepositories(): Promise<
  GitHubRepositorySummary[]
> {
  try {
    const installationOctokit = await createInstallationOctokit()
    const repositories = await installationOctokit.paginate(
      installationOctokit.apps.listReposAccessibleToInstallation,
      { per_page: 100 },
    )

    return repositories.map((repo) => ({
      id: repo.id,
      name: repo.name,
      full_name: repo.full_name,
      private: repo.private,
      html_url: repo.html_url,
      default_branch: repo.default_branch,
    }))
  } catch (error) {
    throw toSafeGitHubApiError(error)
  }
}

/**
 * Retrieves open Pull Requests (with file and line diff stats) for a repository
 * accessible to the configured GitHub App installation.
 */
export async function getRepositoryOpenPullRequests(
  owner: string,
  repo: string,
): Promise<GitHubPullRequestSummary[]> {
  const normalizedOwner = owner.trim()
  const normalizedRepo = repo.trim()

  if (!normalizedOwner || !normalizedRepo) {
    throw new GitHubServiceError(
      400,
      'GITHUB_INVALID_REPOSITORY',
      'Repository owner and name are required.',
    )
  }

  try {
    const installationOctokit = await createInstallationOctokit()

    const openPulls = await installationOctokit.paginate(
      installationOctokit.pulls.list,
      {
        owner: normalizedOwner,
        repo: normalizedRepo,
        state: 'open',
        per_page: 100,
      },
    )

    // Fetch individual PR details to populate changed_files, additions, and deletions,
    // which are omitted by GitHub's list pull requests endpoint.
    const detailedPulls = await Promise.all(
      openPulls.map(async (pr) => {
        const { data } = await installationOctokit.pulls.get({
          owner: normalizedOwner,
          repo: normalizedRepo,
          pull_number: pr.number,
        })

        return {
          number: data.number,
          title: data.title,
          state: data.state,
          head_branch: data.head.ref,
          base_branch: data.base.ref,
          author: data.user?.login ?? 'unknown',
          changed_files: data.changed_files,
          additions: data.additions,
          deletions: data.deletions,
          html_url: data.html_url,
        }
      }),
    )

    return detailedPulls
  } catch (error) {
    throw toSafeGitHubApiError(error)
  }
}

/**
 * Retrieves changed files and diff patches for a specific Pull Request using
 * the GitHub App installation access token.
 */
export async function getRepositoryPullRequestFiles(
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<GitHubPullRequestFileSummary[]> {
  const normalizedOwner = owner.trim()
  const normalizedRepo = repo.trim()

  if (!normalizedOwner || !normalizedRepo) {
    throw new GitHubServiceError(
      400,
      'GITHUB_INVALID_REPOSITORY',
      'Repository owner and name are required.',
    )
  }

  if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
    throw new GitHubServiceError(
      400,
      'GITHUB_INVALID_PULL_NUMBER',
      'A valid positive pull request number is required.',
    )
  }

  try {
    const installationOctokit = await createInstallationOctokit()

    const files = await installationOctokit.paginate(
      installationOctokit.pulls.listFiles,
      {
        owner: normalizedOwner,
        repo: normalizedRepo,
        pull_number: pullNumber,
        per_page: 100,
      },
    )

    return files.map((file) => ({
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      patch: file.patch ?? null,
      blob_url: file.blob_url,
    }))
  } catch (error) {
    throw toSafeGitHubApiError(error)
  }
}

const IGNORED_PATH_SEGMENTS = new Set([
  'node_modules',
  'dist',
  'build',
  '.next',
  '.git',
  'coverage',
])

const RESOLVABLE_SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx']
const MAX_ANALYSIS_SOURCE_FILES = 250
const BLOB_FETCH_CONCURRENCY = 10

function isIgnoredRepoPath(filePath: string): boolean {
  return filePath
    .split('/')
    .some((segment) => IGNORED_PATH_SEGMENTS.has(segment))
}

function isResolvableSourcePath(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  return RESOLVABLE_SOURCE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

async function fetchBlobContents(
  octokit: Octokit,
  owner: string,
  repo: string,
  entries: Array<{ path: string; sha: string }>,
): Promise<RepositorySourceFileInput[]> {
  const results: RepositorySourceFileInput[] = []

  for (let i = 0; i < entries.length; i += BLOB_FETCH_CONCURRENCY) {
    const batch = entries.slice(i, i + BLOB_FETCH_CONCURRENCY)
    const batchResults = await Promise.all(
      batch.map(async (entry) => {
        const { data } = await octokit.git.getBlob({
          owner,
          repo,
          file_sha: entry.sha,
        })

        const content =
          data.encoding === 'base64'
            ? Buffer.from(data.content, 'base64').toString('utf8')
            : data.content

        return {
          path: entry.path,
          content,
        }
      }),
    )

    results.push(...batchResults)
  }

  return results
}

/**
 * Fetches repository TypeScript source files at the PR head commit and runs
 * static TypeScript Compiler API impact analysis.
 */
export async function runPullRequestImpactAnalysis(
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<ImpactAnalysisWithAiResult> {
  const normalizedOwner = owner.trim()
  const normalizedRepo = repo.trim()

  if (!normalizedOwner || !normalizedRepo) {
    throw new GitHubServiceError(
      400,
      'GITHUB_INVALID_REPOSITORY',
      'Repository owner and name are required.',
    )
  }

  if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
    throw new GitHubServiceError(
      400,
      'GITHUB_INVALID_PULL_NUMBER',
      'A valid positive pull request number is required.',
    )
  }

  try {
    const installationOctokit = await createInstallationOctokit()

    const [{ data: pullRequest }, changedFiles] = await Promise.all([
      installationOctokit.pulls.get({
        owner: normalizedOwner,
        repo: normalizedRepo,
        pull_number: pullNumber,
      }),
      installationOctokit.paginate(installationOctokit.pulls.listFiles, {
        owner: normalizedOwner,
        repo: normalizedRepo,
        pull_number: pullNumber,
        per_page: 100,
      }),
    ])

    const headSha = pullRequest.head.sha
    const warnings: string[] = []

    const { data: treeData } = await installationOctokit.git.getTree({
      owner: normalizedOwner,
      repo: normalizedRepo,
      tree_sha: headSha,
      recursive: 'true',
    })

    if (treeData.truncated) {
      warnings.push(
        'Repository file tree was truncated by the GitHub API; some files may not be analyzed.',
      )
    }

    const allRepositoryFilePaths: string[] = []
    const tsBlobEntries: Array<{ path: string; sha: string }> = []

    for (const item of treeData.tree) {
      if (item.type !== 'blob' || !item.path || !item.sha) continue
      if (isIgnoredRepoPath(item.path)) continue

      if (isResolvableSourcePath(item.path)) {
        allRepositoryFilePaths.push(item.path)
      }

      if (isTypeScriptSourceFile(item.path)) {
        tsBlobEntries.push({ path: item.path, sha: item.sha })
      }
    }

    const changedFileSet = new Set(changedFiles.map((file) => file.filename))
    const prioritizedBlobs = [...tsBlobEntries].sort((a, b) => {
      const aChanged = changedFileSet.has(a.path) ? 0 : 1
      const bChanged = changedFileSet.has(b.path) ? 0 : 1
      if (aChanged !== bChanged) return aChanged - bChanged
      return a.path.localeCompare(b.path)
    })

    let blobsToFetch = prioritizedBlobs
    if (prioritizedBlobs.length > MAX_ANALYSIS_SOURCE_FILES) {
      blobsToFetch = prioritizedBlobs.slice(0, MAX_ANALYSIS_SOURCE_FILES)
      warnings.push(
        `Repository contains ${prioritizedBlobs.length} TypeScript files; static analysis inspected the first ${MAX_ANALYSIS_SOURCE_FILES} files.`,
      )
    }

    const sourceFiles = await fetchBlobContents(
      installationOctokit,
      normalizedOwner,
      normalizedRepo,
      blobsToFetch,
    )

    const analysisInput: StaticImpactInput = {
      repository: `${normalizedOwner}/${normalizedRepo}`,
      pullNumber,
      headSha,
      changedFiles: changedFiles.map((file) => ({
        filename: file.filename,
        status: file.status,
      })),
      allRepositoryFilePaths,
      sourceFiles,
      initialWarnings: warnings,
    }

    const staticResult = analyzeStaticImpact(analysisInput)

    const aiAnalysis = await analyzePullRequestRisksWithAi({
      repository: `${normalizedOwner}/${normalizedRepo}`,
      pullNumber,
      pullTitle: pullRequest.title,
      headSha,
      diffFiles: changedFiles.map((file) => ({
        filename: file.filename,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        patch: file.patch ?? null,
      })),
      impactResult: staticResult,
      sourceFiles,
    })

    return {
      ...staticResult,
      aiAnalysis,
    }
  } catch (error) {
    throw toSafeGitHubApiError(error)
  }
}
