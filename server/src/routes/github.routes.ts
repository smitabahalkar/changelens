import { Router, type Request, type Response } from 'express'
import {
  createGitHubReadRateLimiter,
  createImpactAnalysisRateLimiter,
} from '../middleware/rateLimit.middleware.js'
import {
  getInstallationRepositories,
  getRepositoryOpenPullRequests,
  getRepositoryPullRequestFiles,
  GitHubServiceError,
  runPullRequestImpactAnalysis,
} from '../services/github.service.js'

const githubRouter = Router()
const githubReadRateLimiter = createGitHubReadRateLimiter()
const impactAnalysisRateLimiter = createImpactAnalysisRateLimiter()

githubRouter.use(githubReadRateLimiter)

function getSingleParam(param: string | string[] | undefined): string {
  return Array.isArray(param) ? (param[0] ?? '') : (param ?? '')
}

function parsePullNumberParam(
  rawPullNumber: string,
  res: Response,
): number | null {
  if (!rawPullNumber || !/^\d+$/.test(rawPullNumber)) {
    res.status(400).json({
      error: 'GITHUB_INVALID_PULL_NUMBER',
      message: 'Pull request number must be a positive integer.',
    })
    return null
  }

  return Number(rawPullNumber)
}

function handleGitHubRouteError(
  res: Response,
  error: unknown,
  fallbackMessage: string,
) {
  if (error instanceof GitHubServiceError) {
    console.error(`[GitHub] ${error.code}: ${error.message}`)
    res.status(error.statusCode).json({
      error: error.code,
      message: error.message,
    })
    return
  }

  console.error(`[GitHub] ${fallbackMessage}`)
  res.status(500).json({
    error: 'GITHUB_INTERNAL_ERROR',
    message: fallbackMessage,
  })
}

githubRouter.get('/repositories', async (_req: Request, res: Response) => {
  try {
    const repositories = await getInstallationRepositories()
    res.status(200).json({ repositories })
  } catch (error) {
    handleGitHubRouteError(
      res,
      error,
      'Unexpected error retrieving GitHub repositories.',
    )
  }
})

githubRouter.get(
  '/repositories/:owner/:repo/pulls',
  async (req: Request, res: Response) => {
    const owner = getSingleParam(req.params.owner)
    const repo = getSingleParam(req.params.repo)

    try {
      const pullRequests = await getRepositoryOpenPullRequests(owner, repo)
      res.status(200).json({ pull_requests: pullRequests })
    } catch (error) {
      handleGitHubRouteError(
        res,
        error,
        'Unexpected error retrieving repository pull requests.',
      )
    }
  },
)

githubRouter.get(
  '/repositories/:owner/:repo/pulls/:pullNumber/files',
  async (req: Request, res: Response) => {
    const owner = getSingleParam(req.params.owner)
    const repo = getSingleParam(req.params.repo)
    const pullNumber = parsePullNumberParam(
      getSingleParam(req.params.pullNumber),
      res,
    )
    if (pullNumber === null) return

    try {
      const files = await getRepositoryPullRequestFiles(
        owner,
        repo,
        pullNumber,
      )
      res.status(200).json({ files })
    } catch (error) {
      handleGitHubRouteError(
        res,
        error,
        'Unexpected error retrieving pull request files.',
      )
    }
  },
)

githubRouter.post(
  '/repositories/:owner/:repo/pulls/:pullNumber/impact',
  impactAnalysisRateLimiter,
  async (req: Request, res: Response) => {
    const owner = getSingleParam(req.params.owner)
    const repo = getSingleParam(req.params.repo)
    const pullNumber = parsePullNumberParam(
      getSingleParam(req.params.pullNumber),
      res,
    )
    if (pullNumber === null) return

    try {
      const impact = await runPullRequestImpactAnalysis(
        owner,
        repo,
        pullNumber,
      )
      res.status(200).json(impact)
    } catch (error) {
      handleGitHubRouteError(
        res,
        error,
        'Unexpected error running static impact analysis.',
      )
    }
  },
)

export default githubRouter
