import { useEffect, useId, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  GitBranch,
  GitPullRequest,
  Loader2,
  Search,
} from 'lucide-react'
import type { GitHubPullRequest } from '../types/github.ts'

export interface PullRequestSelectProps {
  repositoryFullName: string | null
  pullRequests: readonly GitHubPullRequest[]
  selectedPullRequest: GitHubPullRequest | null
  onSelectPullRequest: (pullRequest: GitHubPullRequest) => void
  isLoading?: boolean
  hasLoaded?: boolean
  error?: string | null
  onRetry?: () => void
  disabled?: boolean
}

/**
 * Section 3: Searchable dropdown of open pull requests for the selected
 * repository, supporting loading, empty, error/retry, and disabled states.
 */
export function PullRequestSelect({
  repositoryFullName,
  pullRequests,
  selectedPullRequest,
  onSelectPullRequest,
  isLoading = false,
  hasLoaded = false,
  error = null,
  onRetry,
  disabled = false,
}: PullRequestSelectProps) {
  const triggerId = useId()
  const searchInputId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')

  const isTriggerDisabled =
    disabled || !repositoryFullName || isLoading || !hasLoaded

  useEffect(() => {
    if (!isOpen) return

    searchInputRef.current?.focus()

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [isOpen])

  const normalizedQuery = query.trim().toLowerCase()
  const filteredPullRequests = pullRequests.filter((pr) => {
    if (!normalizedQuery) return true
    return (
      `#${pr.number}`.includes(normalizedQuery) ||
      pr.title.toLowerCase().includes(normalizedQuery) ||
      pr.head_branch.toLowerCase().includes(normalizedQuery) ||
      pr.base_branch.toLowerCase().includes(normalizedQuery) ||
      pr.author.toLowerCase().includes(normalizedQuery)
    )
  })

  return (
    <div className="field-group" ref={containerRef}>
      <label htmlFor={triggerId} className="field-label">
        Select Pull Request
      </label>

      {isLoading ? (
        <div className="state-box" role="status">
          <div className="state-box-message">
            <Loader2 size={15} className="spin-icon" aria-hidden="true" />
            <span>
              Loading open pull requests for {repositoryFullName}...
            </span>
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
      ) : repositoryFullName && hasLoaded && pullRequests.length === 0 ? (
        <div className="state-box" role="status">
          <div className="state-box-message">
            <GitPullRequest
              size={15}
              className="state-muted-icon"
              aria-hidden="true"
            />
            <span>No open pull requests found in {repositoryFullName}.</span>
          </div>
        </div>
      ) : (
        <div className="searchable-select">
          <button
            id={triggerId}
            type="button"
            className="select-trigger"
            disabled={isTriggerDisabled}
            onClick={() => {
              setIsOpen((prev) => !prev)
              setQuery('')
            }}
            aria-expanded={isOpen}
            aria-haspopup="listbox"
          >
            <span className="select-trigger-value">
              <GitPullRequest
                size={16}
                className="select-leading-icon"
                aria-hidden="true"
              />
              {selectedPullRequest ? (
                <span className="pr-trigger-label">
                  <span className="pr-number">
                    #{selectedPullRequest.number}
                  </span>{' '}
                  <span className="pr-trigger-title">
                    {selectedPullRequest.title}
                  </span>
                </span>
              ) : (
                <span className="select-placeholder">
                  {repositoryFullName
                    ? 'Choose an open pull request...'
                    : 'Select a repository first...'}
                </span>
              )}
            </span>

            <ChevronDown
              size={16}
              className={
                isOpen ? 'select-chevron select-chevron--open' : 'select-chevron'
              }
              aria-hidden="true"
            />
          </button>

          {isOpen && !isTriggerDisabled && (
            <div
              className="dropdown-panel"
              role="dialog"
              aria-label="Open pull requests"
            >
              <div className="dropdown-search">
                <Search
                  size={14}
                  className="dropdown-search-icon"
                  aria-hidden="true"
                />
                <label htmlFor={searchInputId} className="sr-only">
                  Search pull requests
                </label>
                <input
                  ref={searchInputRef}
                  id={searchInputId}
                  type="text"
                  className="dropdown-search-input"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by PR #, title, branch, or author..."
                />
              </div>

              <div
                className="dropdown-list"
                role="listbox"
                aria-label="Open pull requests list"
              >
                {filteredPullRequests.length === 0 ? (
                  <div className="dropdown-empty">
                    No pull requests match "{query.trim()}".
                  </div>
                ) : (
                  filteredPullRequests.map((pr) => {
                    const isSelected = selectedPullRequest?.number === pr.number
                    return (
                      <button
                        key={pr.number}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={
                          isSelected
                            ? 'dropdown-option dropdown-option--selected'
                            : 'dropdown-option'
                        }
                        onClick={() => {
                          onSelectPullRequest(pr)
                          setIsOpen(false)
                          setQuery('')
                        }}
                      >
                        <div className="pr-option-content">
                          <div className="pr-option-top">
                            <span className="pr-number">#{pr.number}</span>
                            <span className="pr-option-title">{pr.title}</span>
                          </div>
                          <div className="pr-option-meta">
                            <span className="branch-flow">
                              <GitBranch size={12} aria-hidden="true" />
                              <code>{pr.head_branch}</code>
                              <span aria-hidden="true">→</span>
                              <code>{pr.base_branch}</code>
                            </span>
                            <span className="pr-author">@{pr.author}</span>
                          </div>
                        </div>

                        {isSelected && (
                          <Check
                            size={14}
                            className="option-check-icon"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
