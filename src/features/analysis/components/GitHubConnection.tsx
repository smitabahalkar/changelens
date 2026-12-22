import { Loader2, RefreshCw } from 'lucide-react'

export interface GitHubConnectionProps {
  isLoading: boolean
  error: string | null
  repositoryCount: number
  onRefresh: () => void
  disabled?: boolean
}

function GitHubMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  )
}

/**
 * Section 1: Displays the live backend GitHub App installation connection status.
 */
export function GitHubConnection({
  isLoading,
  error,
  repositoryCount,
  onRefresh,
  disabled = false,
}: GitHubConnectionProps) {
  const isConnected = !isLoading && !error

  const statusBadgeClass = isConnected
    ? 'status-badge status-badge--success'
    : 'status-badge status-badge--muted'

  const statusLabel = isLoading
    ? 'Checking'
    : error
      ? 'Unavailable'
      : 'Connected'

  return (
    <section
      className="panel workflow-section"
      aria-labelledby="github-connection-heading"
    >
      <div className="github-connection-row">
        <div className="github-identity">
          <div className="github-icon-box">
            <GitHubMark />
          </div>

          <div className="github-copy">
            <div className="github-title-row">
              <h2
                id="github-connection-heading"
                className="form-section-title"
              >
                GitHub App
              </h2>
              <span className={statusBadgeClass}>
                <span className="status-dot" aria-hidden="true" />
                {statusLabel}
              </span>
            </div>

            {isLoading ? (
              <p className="form-section-description">
                Connecting to the configured ChangeLens GitHub App installation...
              </p>
            ) : error ? (
              <p className="form-section-description">
                Unable to reach the configured GitHub App installation. Verify
                backend credentials and try again.
              </p>
            ) : (
              <p className="github-account-meta">
                Authenticated via backend GitHub App installation{' '}
                <span className="account-separator">·</span>{' '}
                {repositoryCount}{' '}
                {repositoryCount === 1 ? 'repository' : 'repositories'} accessible
              </p>
            )}
          </div>
        </div>

        <div className="github-actions">
          <button
            type="button"
            className="btn-secondary"
            disabled={isLoading || disabled}
            onClick={onRefresh}
          >
            {isLoading ? (
              <>
                <Loader2 size={14} className="spin-icon" aria-hidden="true" />
                <span>Refreshing...</span>
              </>
            ) : (
              <>
                <RefreshCw size={14} aria-hidden="true" />
                <span>{error ? 'Retry' : 'Refresh'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  )
}
