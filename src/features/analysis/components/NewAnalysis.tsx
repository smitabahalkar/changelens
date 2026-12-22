import { useEffect, useRef, useState } from 'react'
import { Loader2, ScanSearch } from 'lucide-react'
import {
  analyzePullRequestImpact,
  fetchGitHubRepositories,
  fetchRepositoryPullRequestFiles,
  fetchRepositoryPullRequests,
} from '../../../services/githubApi.ts'
import type { SaveAnalysisInput } from '../services/analysisHistory.ts'
import { executeAbortableRequest } from '../services/asyncRequest.ts'
import type {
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

export interface NewAnalysisProps {
  onAnalysisCompleted?: (input: SaveAnalysisInput) => void
}

/**
 * GitHub-first Pull Request analysis screen:
 * Select Repository -> Select Pull Request -> Inspect Changed Files -> Analyze Impact.
 */
export function NewAnalysis({ onAnalysisCompleted }: NewAnalysisProps = {}) {
  const [repositories, setRepositories] = useState<readonly GitHubRepository[]>(
    [],
  )
  const [isLoadingRepos, setIsLoadingRepos] = useState(true)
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

  const analysisAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      analysisAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    void executeAbortableRequest({
      signal: controller.signal,
      request: () => fetchGitHubRepositories(controller.signal),
      fallbackErrorMessage: 'Failed to load repositories from GitHub.',
      onSuccess: (fetchedRepositories) => {
        setRepositories(fetchedRepositories)
        setRepoError(null)
        setIsLoadingRepos(false)
      },
      onError: (message) => {
        setRepositories([])
        setRepoError(message)
        setIsLoadingRepos(false)
      },
    })

    return () => {
      controller.abort()
    }
  }, [repoFetchVersion])

  useEffect(() => {
    if (!selectedRepository) return

    const [owner, repoFromFullName] = selectedRepository.full_name.split('/')
    const repoName = repoFromFullName || selectedRepository.name
    if (!owner || !repoName) return

    const controller = new AbortController()

    void executeAbortableRequest({
      signal: controller.signal,
      request: () =>
        fetchRepositoryPullRequests(owner, repoName, controller.signal),
      fallbackErrorMessage: 'Failed to load pull requests from GitHub.',
      onSuccess: (fetchedPullRequests) => {
        setPullRequests(fetchedPullRequests)
        setPrError(null)
        setHasLoadedPrs(true)
        setIsLoadingPrs(false)
      },
      onError: (message) => {
        setPullRequests([])
        setPrError(message)
        setHasLoadedPrs(false)
        setIsLoadingPrs(false)
      },
    })

    return () => {
      controller.abort()
    }
  }, [selectedRepository, prFetchVersion])

  useEffect(() => {
    if (!selectedRepository || !selectedPullRequest) return

    const [owner, repoFromFullName] = selectedRepository.full_name.split('/')
    const repoName = repoFromFullName || selectedRepository.name
    if (!owner || !repoName) return

    const controller = new AbortController()

    void executeAbortableRequest({
      signal: controller.signal,
      request: () =>
        fetchRepositoryPullRequestFiles(
          owner,
          repoName,
          selectedPullRequest.number,
          controller.signal,
        ),
      fallbackErrorMessage: 'Failed to load pull request changed files.',
      onSuccess: (fetchedFiles) => {
        setPrFiles(fetchedFiles)
        setFilesError(null)
        setIsLoadingFiles(false)
      },
      onError: (message) => {
        setPrFiles([])
        setFilesError(message)
        setIsLoadingFiles(false)
      },
    })

    return () => {
      controller.abort()
    }
  }, [selectedRepository, selectedPullRequest, filesFetchVersion])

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

  const handleRetryRepositories = () => {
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

    await executeAbortableRequest({
      signal: controller.signal,
      request: () =>
        analyzePullRequestImpact(
          owner,
          repoName,
          selectedPullRequest.number,
          controller.signal,
        ),
      fallbackErrorMessage: 'Failed to run static impact analysis.',
      onSuccess: (result) => {
        setImpactResult(result)
        setIsAnalyzing(false)
        onAnalysisCompleted?.({
          repository: selectedRepository.full_name,
          pullNumber: selectedPullRequest.number,
          pullTitle: selectedPullRequest.title,
          result,
        })
      },
      onError: (message) => {
        setImpactResult(null)
        setImpactError(message)
        setIsAnalyzing(false)
      },
    })
  }

  const canAnalyze =
    Boolean(selectedRepository && selectedPullRequest) && !isAnalyzing

  const showImpactSection =
    Boolean(selectedRepository && selectedPullRequest && !isLoadingPrs) &&
    Boolean(isAnalyzing || impactResult || impactError)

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
          isLoading={isLoadingRepos}
          error={repoError}
          repositoryCount={repositories.length}
          onRefresh={handleRetryRepositories}
          disabled={isAnalyzing}
        />

        <RepositorySelect
          repositories={repositories}
          selectedRepository={selectedRepository}
          onSelectRepository={handleSelectRepository}
          isLoading={isLoadingRepos}
          error={repoError}
          onRetry={handleRetryRepositories}
          disabled={isAnalyzing}
        />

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

        {selectedRepository && selectedPullRequest && !isLoadingPrs && (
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
            repositoryFullName={selectedRepository?.full_name}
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
