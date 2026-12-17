import { useEffect, useRef, useState } from 'react'
import { Info, Loader2, ScanSearch } from 'lucide-react'
import {
  MOCK_GITHUB_ACCOUNTS,
  MOCK_PULL_REQUESTS,
  MOCK_REPOSITORIES,
} from '../services/mockGitHubData.ts'
import type {
  GitHubAccount,
  GitHubRepository,
  PullRequestItem,
} from '../types/github.ts'
import { GitHubConnection } from './GitHubConnection.tsx'
import { PullRequestPreview } from './PullRequestPreview.tsx'
import { PullRequestSelect } from './PullRequestSelect.tsx'
import { RepositorySelect } from './RepositorySelect.tsx'

/**
 * GitHub-first Pull Request analysis screen:
 * Connect GitHub -> Select Repository -> Select Pull Request -> Analyze.
 */
export function NewAnalysis() {
  const [connectedAccount, setConnectedAccount] =
    useState<GitHubAccount | null>(null)
  const [isConnecting, setIsConnecting] = useState(false)

  const [selectedRepository, setSelectedRepository] =
    useState<GitHubRepository | null>(null)
  const [pullRequests, setPullRequests] = useState<readonly PullRequestItem[]>(
    [],
  )
  const [isLoadingPrs, setIsLoadingPrs] = useState(false)
  const [prError, setPrError] = useState<string | null>(null)

  const [selectedPullRequest, setSelectedPullRequest] =
    useState<PullRequestItem | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysisMessage, setAnalysisMessage] = useState<string | null>(null)

  const timersRef = useRef<number[]>([])

  useEffect(() => {
    const activeTimers = timersRef.current
    return () => {
      for (const timerId of activeTimers) {
        window.clearTimeout(timerId)
      }
    }
  }, [])

  const scheduleTimeout = (callback: () => void, delayMs: number) => {
    const timerId = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((id) => id !== timerId)
      callback()
    }, delayMs)
    timersRef.current.push(timerId)
  }

  const loadPullRequestsForRepo = (repo: GitHubRepository) => {
    setIsLoadingPrs(true)
    setPrError(null)
    setPullRequests([])

    scheduleTimeout(() => {
      const repoPrs = MOCK_PULL_REQUESTS.filter(
        (pr) => pr.repositoryId === repo.id,
      )
      setPullRequests(repoPrs)
      setIsLoadingPrs(false)
    }, 220)
  }

  const handleConnect = (account: GitHubAccount) => {
    setIsConnecting(true)
    setAnalysisMessage(null)

    scheduleTimeout(() => {
      setConnectedAccount(account)
      setSelectedRepository(null)
      setPullRequests([])
      setSelectedPullRequest(null)
      setPrError(null)
      setIsConnecting(false)
    }, 250)
  }

  const handleDisconnect = () => {
    setConnectedAccount(null)
    setSelectedRepository(null)
    setPullRequests([])
    setSelectedPullRequest(null)
    setPrError(null)
    setIsAnalyzing(false)
    setAnalysisMessage(null)
  }

  const handleSelectRepository = (repository: GitHubRepository) => {
    setSelectedRepository(repository)
    setSelectedPullRequest(null)
    setAnalysisMessage(null)
    loadPullRequestsForRepo(repository)
  }

  const handleSelectPullRequest = (pullRequest: PullRequestItem) => {
    setSelectedPullRequest(pullRequest)
    setAnalysisMessage(null)
  }

  const handleAnalyzePullRequest = () => {
    if (!selectedRepository || !selectedPullRequest || isAnalyzing) return

    setIsAnalyzing(true)
    setAnalysisMessage(null)

    scheduleTimeout(() => {
      setIsAnalyzing(false)
      setAnalysisMessage(
        `Prepared ${selectedRepository.fullName} PR #${selectedPullRequest.number} for review. GitHub/backend analysis integration will be connected in the next development phase.`,
      )
    }, 450)
  }

  const canAnalyze =
    Boolean(selectedRepository && selectedPullRequest) && !isAnalyzing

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
            repositories={MOCK_REPOSITORIES}
            selectedRepository={selectedRepository}
            onSelectRepository={handleSelectRepository}
            disabled={isAnalyzing}
          />
        )}

        {connectedAccount && selectedRepository && (
          <section
            className="panel workflow-section"
            aria-label="Pull Request selection"
          >
            <PullRequestSelect
              repositoryFullName={selectedRepository.fullName}
              pullRequests={pullRequests}
              selectedPullRequest={selectedPullRequest}
              onSelectPullRequest={handleSelectPullRequest}
              isLoading={isLoadingPrs}
              error={prError}
              onRetry={() => loadPullRequestsForRepo(selectedRepository)}
              disabled={isAnalyzing}
            />

            {selectedPullRequest && !isLoadingPrs && (
              <PullRequestPreview pullRequest={selectedPullRequest} />
            )}
          </section>
        )}

        {analysisMessage && (
          <div className="submission-notice" role="status">
            <Info
              size={16}
              className="submission-notice-icon"
              aria-hidden="true"
            />
            <span>{analysisMessage}</span>
          </div>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="btn-primary btn-analyze"
            disabled={!canAnalyze}
            onClick={handleAnalyzePullRequest}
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
      </div>
    </div>
  )
}
