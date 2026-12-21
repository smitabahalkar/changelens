import { FileCode2, GitBranch, GitPullRequest } from 'lucide-react'
import type { GitHubPullRequest } from '../types/github.ts'

export interface PullRequestPreviewProps {
  pullRequest: GitHubPullRequest
}

/**
 * Compact preview panel showing metadata and diff stats for the selected PR.
 */
export function PullRequestPreview({ pullRequest }: PullRequestPreviewProps) {
  const statusLabel =
    pullRequest.state.charAt(0).toUpperCase() + pullRequest.state.slice(1)

  return (
    <div className="pr-preview" aria-label="Selected pull request summary">
      <div className="pr-preview-header">
        <div className="pr-preview-title-group">
          <span className="pr-preview-number">#{pullRequest.number}</span>
          <h3 className="pr-preview-title">{pullRequest.title}</h3>
        </div>

        <span className="status-badge status-badge--success">
          <GitPullRequest size={12} aria-hidden="true" />
          {statusLabel}
        </span>
      </div>

      <div className="pr-preview-details">
        <div className="pr-preview-branches">
          <GitBranch size={13} className="pr-branch-icon" aria-hidden="true" />
          <code className="branch-chip">{pullRequest.head_branch}</code>
          <span className="branch-arrow" aria-hidden="true">
            →
          </span>
          <code className="branch-chip">{pullRequest.base_branch}</code>
        </div>

        <div className="pr-preview-stats">
          <span className="pr-stat-files">
            <FileCode2 size={13} aria-hidden="true" />
            {pullRequest.changed_files}{' '}
            {pullRequest.changed_files === 1 ? 'file changed' : 'files changed'}
          </span>
          <span className="pr-stat-additions">+{pullRequest.additions}</span>
          <span className="pr-stat-deletions">-{pullRequest.deletions}</span>
        </div>
      </div>
    </div>
  )
}
