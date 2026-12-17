import { FileCode2, GitBranch, GitPullRequest } from 'lucide-react'
import type { PullRequestItem } from '../types/github.ts'

export interface PullRequestPreviewProps {
  pullRequest: PullRequestItem
}

/**
 * Compact preview panel showing metadata and diff stats for the selected PR.
 */
export function PullRequestPreview({ pullRequest }: PullRequestPreviewProps) {
  return (
    <div className="pr-preview" aria-label="Selected pull request summary">
      <div className="pr-preview-header">
        <div className="pr-preview-title-group">
          <span className="pr-preview-number">#{pullRequest.number}</span>
          <h3 className="pr-preview-title">{pullRequest.title}</h3>
        </div>

        <span className="status-badge status-badge--success">
          <GitPullRequest size={12} aria-hidden="true" />
          Open
        </span>
      </div>

      <div className="pr-preview-details">
        <div className="pr-preview-branches">
          <GitBranch size={13} className="pr-branch-icon" aria-hidden="true" />
          <code className="branch-chip">{pullRequest.sourceBranch}</code>
          <span className="branch-arrow" aria-hidden="true">
            →
          </span>
          <code className="branch-chip">{pullRequest.targetBranch}</code>
        </div>

        <div className="pr-preview-stats">
          <span className="pr-stat-files">
            <FileCode2 size={13} aria-hidden="true" />
            {pullRequest.changedFiles}{' '}
            {pullRequest.changedFiles === 1 ? 'file changed' : 'files changed'}
          </span>
          <span className="pr-stat-additions">+{pullRequest.additions}</span>
          <span className="pr-stat-deletions">-{pullRequest.deletions}</span>
        </div>
      </div>
    </div>
  )
}
