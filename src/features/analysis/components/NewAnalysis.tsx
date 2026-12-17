import { useEffect, useRef, useState } from 'react'
import { Loader2, ScanSearch } from 'lucide-react'
import {
  analyzePullRequestImpact,
  fetchGitHubRepositories,
  fetchRepositoryPullRequestFiles,
  fetchRepositoryPullRequests,
} from '../../../services/githubApi.ts'
import { MOCK_GITHUB_ACCOUNTS } from '../services/mockGitHubData.ts'
import type {
  GitHubAccount,
  GitHubPullRequest,
  GitHubPullRequestFile,
  GitHubRepository,
  ImpactAnalysisResult,
} from '../types/github.ts'
import { GitHubConnection } from './GitHubConnection.tsx'
import { ImpactAnalysisResults } from './ImpactAnalysisResults.tsx'
import { PullRequestFiles } from './PullRequestFiles.tsx'
import { PullRequestPreview } from './PullRequestPreview.tsx'
import { PullRequestSelect } from './PullRequestSelect.tsx'
import { RepositorySelect } from './RepositorySelect.tsx'

/**
 * GitHub-first Pull Request analysis screen:
 * Connect GitHub -> Select Repository -> Select Pull Request -> Inspect Changed Files -> Analyze Impact.
 */
export function NewAnalysis() {
  const [connectedAccount, setConnectedAccount] =
    useState<GitHubAccount | null>(MOCK_GITHUB_ACCOUNTS[0])
  const [isConnecting, setIsConnecting] = useState(false)

  const [repositories, setRepositories] = useState<readonly GitHubRepository[]>(
    [],
  )
  const [isLoadingRepos, setIsLoadingRepos] = useState(
    Boolean(MOCK_GITHUB_ACCOUNTS[0]),
  )
  const [repoError, setRepoError] = useState<string | null>(null)
  const [repoFetchVersion, setRepoFetchVersion] = useState(0)
  const [selectedRepository, setSelectedRepository] =
    useState<GitHubRepository | null>(null)

  const [pullRequests, setPullRequests] = useState<
    readonly GitHubPullRequest[]
  >([])
  const [isLoadingPrs, setIsLoadingPrs] = useState(false)
  const [hasLoadedPrs, setHasLoadedPrs] = useState(false)
  const [prError, setPrError] = useState<string | null>(null)
  const [prFetchVersion, setPrFetchVersion] = useState(0)
  const [selectedPullRequest, setSelectedPullRequest] =
    useState<GitHubPullRequest | null>(null)

  const [prFiles, setPrFiles] = useState<readonly GitHubPullRequestFile[]>([])
  const [isLoadingFiles, setIsLoadingFiles] = useState(false)
  const [filesError, setFilesError] = useState<string | null>(null)
  const [filesFetchVersion, setFilesFetchVersion] = useState(0)

  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [impactResult, setImpactResult] = useState<ImpactAnalysisResult | null>(
    null,
  )
  const [impactError, setImpactError] = useState<string | null>(null)

  const timersRef = useRef<number[]>([])
  const analysisAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const activeTimers = timersRef.current
    return () => {
      for (const timerId of activeTimers) {
        window.clearTimeout(timerId)
      }
      analysisAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!connectedAccount) return

    const controller = new AbortController()

    fetchGitHubRepositories(controller.signal)
      .then((fetchedRepositories) => {
        if (controller.signal.aborted) return
        setRepositories(fetchedRepositories)
        setRepoError(null)
        setIsLoadingRepos(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }

        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Failed to load repositories from GitHub.'

        setRepositories([])
        setRepoError(message)
        setIsLoadingRepos(false)
      })

    return () => {
      controller.abort()
    }
  }, [connectedAccount, repoFetchVersion])

  useEffect(() => {
    if (!connectedAccount || !selectedRepository) return

    const [owner, repoFromFullName] = selectedRepository.full_name.split('/')
    const repoName = repoFromFullName || selectedRepository.name
    if (!owner || !repoName) return

    const controller = new AbortController()

    fetchRepositoryPullRequests(owner, repoName, controller.signal)
      .then((fetchedPullRequests) => {
        if (controller.signal.aborted) return
        setPullRequests(fetchedPullRequests)
        setPrError(null)
        setHasLoadedPrs(true)
        setIsLoadingPrs(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }

        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Failed to load pull requests from GitHub.'

        setPullRequests([])
        setPrError(message)
        setHasLoadedPrs(false)
        setIsLoadingPrs(false)
      })

    return () => {
      controller.abort()
    }
  }, [connectedAccount, selectedRepository, prFetchVersion])

  useEffect(() => {
    if (!connectedAccount || !selectedRepository || !selectedPullRequest) return

    const [owner, repoFromFullName] = selectedRepository.full_name.split('/')
    const repoName = repoFromFullName || selectedRepository.name
    if (!owner || !repoName) return

    const controller = new AbortController()

    fetchRepositoryPullRequestFiles(
      owner,
      repoName,
      selectedPullRequest.number,
      controller.signal,
    )
      .then((fetchedFiles) => {
        if (controller.signal.aborted) return
        setPrFiles(fetchedFiles)
        setFilesError(null)
        setIsLoadingFiles(false)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }

        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Failed to load pull request changed files.'

        setPrFiles([])
        setFilesError(message)
        setIsLoadingFiles(false)
      })

    return () => {
      controller.abort()
    }
  }, [
    connectedAccount,
    selectedRepository,
    selectedPullRequest,
    filesFetchVersion,
  ])

  const scheduleTimeout = (callback: () => void, delayMs: number) => {
    const timerId = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((id) => id !== timerId)
      callback()
    }, delayMs)
    timersRef.current.push(timerId)
  }

  const resetPrFilesState = () => {
    setPrFiles([])
    setIsLoadingFiles(false)
    setFilesError(null)
  }

  const resetImpactState = () => {
    analysisAbortRef.current?.abort()
    analysisAbortRef.current = null
    setIsAnalyzing(false)
    setImpactResult(null)
    setImpactError(null)
  }

  const handleConnect = (account: GitHubAccount) => {
    setIsConnecting(true)
    resetImpactState()

    scheduleTimeout(() => {
      setConnectedAccount(account)
      setRepositories([])
      setRepoError(null)
      setIsLoadingRepos(true)
      setRepoFetchVersion((version) => version + 1)
      setSelectedRepository(null)
      setPullRequests([])
      setIsLoadingPrs(false)
      setHasLoadedPrs(false)
      setSelectedPullRequest(null)
      setPrError(null)
      resetPrFilesState()
      setIsConnecting(false)
    }, 250)
  }

  const handleDisconnect = () => {
    setConnectedAccount(null)
    setRepositories([])
    setIsLoadingRepos(false)
    setRepoError(null)
    setSelectedRepository(null)
    setPullRequests([])
    setIsLoadingPrs(false)
    setHasLoadedPrs(false)
    setSelectedPullRequest(null)
    setPrError(null)
    resetPrFilesState()
    resetImpactState()
  }

  const handleRetryRepositories = () => {
    if (!connectedAccount) return
    setIsLoadingRepos(true)
    setRepoError(null)
    setRepoFetchVersion((version) => version + 1)
  }

  const handleSelectRepository = (repository: GitHubRepository) => {
    setSelectedRepository({
      id: repository.id,
      name: repository.name,
      full_name: repository.full_name,
      private: repository.private,
      html_url: repository.html_url,
      default_branch: repository.default_branch,
    })
    setSelectedPullRequest(null)
    setPullRequests([])
    setPrError(null)
    setHasLoadedPrs(false)
    setIsLoadingPrs(true)
    setPrFetchVersion((version) => version + 1)
    resetPrFilesState()
    resetImpactState()
  }

  const handleRetryPullRequests = () => {
    if (!selectedRepository) return
    setIsLoadingPrs(true)
    setHasLoadedPrs(false)
    setPrError(null)
    setPrFetchVersion((version) => version + 1)
  }

  const handleSelectPullRequest = (pullRequest: GitHubPullRequest) => {
    setSelectedPullRequest({
      number: pullRequest.number,
      title: pullRequest.title,
      state: pullRequest.state,
      head_branch: pullRequest.head_branch,
      base_branch: pullRequest.base_branch,
      author: pullRequest.author,
      changed_files: pullRequest.changed_files,
      additions: pullRequest.additions,
      deletions: pullRequest.deletions,
      html_url: pullRequest.html_url,
    })
    setPrFiles([])
    setFilesError(null)
    setIsLoadingFiles(true)
    setFilesFetchVersion((version) => version + 1)
    resetImpactState()
  }

  const handleRetryFiles = () => {
    if (!selectedRepository || !selectedPullRequest) return
    setIsLoadingFiles(true)
    setFilesError(null)
    setFilesFetchVersion((version) => version + 1)
  }

  const handleAnalyzePullRequest = async () => {
    if (!selectedRepository || !selectedPullRequest || isAnalyzing) return

    const [owner, repoFromFullName] = selectedRepository.full_name.split('/')
    const repoName = repoFromFullName || selectedRepository.name
    if (!owner || !repoName) return

    analysisAbortRef.current?.abort()
    const controller = new AbortController()
    analysisAbortRef.current = controller

    setIsAnalyzing(true)
    setImpactError(null)

    try {
      const result = await analyzePullRequestImpact(
        owner,
        repoName,
        selectedPullRequest.number,
        controller.signal,
      )
      if (controller.signal.aborted) return

      setImpactResult(result)
      setIsAnalyzing(false)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Failed to run static impact analysis.'

      setImpactResult(null)
      setImpactError(message)
      setIsAnalyzing(false)
    }
  }

  const canAnalyze =
    Boolean(selectedRepository && selectedPullRequest) && !isAnalyzing

  const showImpactSection =
    Boolean(
      connectedAccount &&
        selectedRepository &&
        selectedPullRequest &&
        !isLoadingPrs,
    ) && Boolean(isAnalyzing || impactResult || impactError)

  return (
    <div className="new-analysis">
      <header className="page-header">
        <h1 className="page-title">New Analysis</h1>
        <p className="page-subtitle">
          Analyze your pull request to understand potential code impact and
          regression risks before merging.
        </p>
      </header>

      <div className="workflow-stack">
        <GitHubConnection
          connectedAccount={connectedAccount}
          availableAccounts={MOCK_GITHUB_ACCOUNTS}
          isConnecting={isConnecting}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
        />

        {connectedAccount && (
          <RepositorySelect
            repositories={repositories}
            selectedRepository={selectedRepository}
            onSelectRepository={handleSelectRepository}
            isLoading={isLoadingRepos}
            error={repoError}
            onRetry={handleRetryRepositories}
            disabled={isAnalyzing}
          />
        )}

        {connectedAccount && (
          <section
            className="panel workflow-section"
            aria-label="Pull Request selection"
          >
            <PullRequestSelect
              repositoryFullName={selectedRepository?.full_name ?? null}
              pullRequests={pullRequests}
              selectedPullRequest={selectedPullRequest}
              onSelectPullRequest={handleSelectPullRequest}
              isLoading={isLoadingPrs}
              hasLoaded={hasLoadedPrs}
              error={prError}
              onRetry={handleRetryPullRequests}
              disabled={isAnalyzing}
            />

            {selectedPullRequest && !isLoadingPrs && (
              <PullRequestPreview pullRequest={selectedPullRequest} />
            )}
          </section>
        )}

        {connectedAccount &&
          selectedRepository &&
          selectedPullRequest &&
          !isLoadingPrs && (
            <PullRequestFiles
              key={`${selectedRepository.id}-${selectedPullRequest.number}`}
              pullRequestNumber={selectedPullRequest.number}
              files={prFiles}
              isLoading={isLoadingFiles}
              error={filesError}
              onRetry={handleRetryFiles}
            />
          )}

        <div className="form-actions">
          <button
            type="button"
            className="btn-primary btn-analyze"
            disabled={!canAnalyze}
            onClick={() => void handleAnalyzePullRequest()}
          >
            {isAnalyzing ? (
              <>
                <Loader2 size={16} className="spin-icon" aria-hidden="true" />
                <span>Analyzing Pull Request...</span>
              </>
            ) : (
              <>
                <ScanSearch size={16} strokeWidth={2} aria-hidden="true" />
                <span>Analyze Pull Request</span>
              </>
            )}
          </button>
        </div>

        {showImpactSection && selectedPullRequest && (
          <ImpactAnalysisResults
            pullRequestNumber={selectedPullRequest.number}
            result={impactResult}
            isLoading={isAnalyzing}
            error={impactError}
            onRetry={() => void handleAnalyzePullRequest()}
          />
        )}
      </div>
    </div>
  )
}
