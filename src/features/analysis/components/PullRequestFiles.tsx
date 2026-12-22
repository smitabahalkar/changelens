import { useState } from 'react'
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  Loader2,
} from 'lucide-react'
import type { GitHubPullRequestFile } from '../types/github.ts'

export interface PullRequestFilesProps {
  pullRequestNumber: number
  files: readonly GitHubPullRequestFile[]
  isLoading: boolean
  error: string | null
  onRetry?: () => void
}
// ChangeLens static dependency analysis test
const STATUS_BADGE_CLASSES: Record<string, string> = {
  added: 'file-change-badge file-change-badge--added',
  removed: 'file-change-badge file-change-badge--removed',
  modified: 'file-change-badge file-change-badge--modified',
  renamed: 'file-change-badge file-change-badge--modified',
  changed: 'file-change-badge file-change-badge--modified',
}

function getDiffLineClass(line: string): string {
  if (line.startsWith('@@')) return 'diff-line diff-line--hunk'
  if (line.startsWith('+')) return 'diff-line diff-line--add'
  if (line.startsWith('-')) return 'diff-line diff-line--del'
  return 'diff-line diff-line--context'
}

/**
 * Displays changed files for the selected Pull Request with expandable
 * unified diff patches and distinct added/removed line styling.
 */
export function PullRequestFiles({
  pullRequestNumber,
  files,
  isLoading,
  error,
  onRetry,
}: PullRequestFilesProps) {
  const [expandedFilenames, setExpandedFilenames] = useState<
    ReadonlySet<string>
  >(() => new Set())

  const toggleFile = (filename: string) => {
    setExpandedFilenames((prev) => {
      const next = new Set(prev)
      if (next.has(filename)) {
        next.delete(filename)
      } else {
        next.add(filename)
      }
      return next
    })
  }

  return (
    <section
      className="panel workflow-section"
      aria-labelledby="pr-files-heading"
    >
      <div className="pr-files-header">
        <div>
          <h2 id="pr-files-heading" className="form-section-title">
            Changed Files
          </h2>
          <p className="form-section-description">
            Inspect modified files and unified diffs for PR #{pullRequestNumber}.
          </p>
        </div>

        {!isLoading && !error && files.length > 0 && (
          <span className="pr-files-count">
            {files.length} {files.length === 1 ? 'file' : 'files'}
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="state-box" role="status">
          <div className="state-box-message">
            <Loader2 size={15} className="spin-icon" aria-hidden="true" />
            <span>Loading changed files for PR #{pullRequestNumber}...</span>
          </div>
        </div>
      ) : error ? (
        <div className="state-box state-box--error" role="alert">
          <div className="state-box-message">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      ) : files.length === 0 ? (
        <div className="state-box" role="status">
          <div className="state-box-message">
            <FileCode2
              size={15}
              className="state-muted-icon"
              aria-hidden="true"
            />
            <span>No changed files found in PR #{pullRequestNumber}.</span>
          </div>
        </div>
      ) : (
        <ul className="pr-files-list" aria-label="Pull request changed files">
          {files.map((file) => {
            const isExpanded = expandedFilenames.has(file.filename)
            const statusClass =
              STATUS_BADGE_CLASSES[file.status] ?? 'file-change-badge'
            const patchLines =
              file.patch && file.patch.length > 0 ? file.patch.split('\n') : null

            return (
              <li key={file.filename} className="pr-file-item">
                <div className="pr-file-row">
                  <button
                    type="button"
                    className="pr-file-toggle"
                    onClick={() => toggleFile(file.filename)}
                    aria-expanded={isExpanded}
                  >
                    <span className="pr-file-main">
                      {isExpanded ? (
                        <ChevronDown
                          size={15}
                          className="pr-file-chevron"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronRight
                          size={15}
                          className="pr-file-chevron"
                          aria-hidden="true"
                        />
                      )}
                      <FileCode2
                        size={15}
                        className="pr-file-icon"
                        aria-hidden="true"
                      />
                      <span className="pr-file-name">{file.filename}</span>
                      <span className={statusClass}>{file.status}</span>
                    </span>

                    <span className="pr-file-stats">
                      <span className="pr-stat-additions">
                        +{file.additions}
                      </span>
                      <span className="pr-stat-deletions">
                        -{file.deletions}
                      </span>
                    </span>
                  </button>

                  {file.blob_url && (
                    <a
                      href={file.blob_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pr-file-blob-link"
                      aria-label={`Open ${file.filename} on GitHub`}
                      title="View file on GitHub"
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>

                {isExpanded && (
                  <div className="pr-diff-body">
                    {patchLines ? (
                      <div className="pr-diff-scroll">
                        <pre className="pr-diff-pre">
                          <code>
                            {patchLines.map((line, index) => (
                              <span
                                key={`${file.filename}-${index}`}
                                className={getDiffLineClass(line)}
                              >
                                {line === '' ? ' ' : line}
                              </span>
                            ))}
                          </code>
                        </pre>
                      </div>
                    ) : (
                      <p className="pr-diff-empty">
                        Diff preview unavailable for this file (binary file,
                        large diff, or mode-only change).
                      </p>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
