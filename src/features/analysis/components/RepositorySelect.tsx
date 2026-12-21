import { useEffect, useId, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  FolderGit2,
  Loader2,
  Search,
} from 'lucide-react'
import type { GitHubRepository } from '../types/github.ts'

export interface RepositorySelectProps {
  repositories: readonly GitHubRepository[]
  selectedRepository: GitHubRepository | null
  onSelectRepository: (repository: GitHubRepository) => void
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
  disabled?: boolean
}

/**
 * Section 2: Searchable repository dropdown populated from the backend GitHub
 * repositories API, with loading, empty, and retryable error states.
 */
export function RepositorySelect({
  repositories,
  selectedRepository,
  onSelectRepository,
  isLoading = false,
  error = null,
  onRetry,
  disabled = false,
}: RepositorySelectProps) {
  const triggerId = useId()
  const searchInputId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')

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
  const filteredRepositories = repositories.filter((repo) => {
    if (!normalizedQuery) return true
    const visibility = repo.private ? 'private' : 'public'
    return (
      repo.full_name.toLowerCase().includes(normalizedQuery) ||
      repo.name.toLowerCase().includes(normalizedQuery) ||
      visibility.includes(normalizedQuery)
    )
  })

  return (
    <section
      className="panel workflow-section"
      aria-labelledby="repo-select-heading"
    >
      <div className="field-group" ref={containerRef}>
        <label
          id="repo-select-heading"
          htmlFor={triggerId}
          className="field-label"
        >
          Select Repository
        </label>

        {isLoading ? (
          <div className="state-box" role="status">
            <div className="state-box-message">
              <Loader2 size={15} className="spin-icon" aria-hidden="true" />
              <span>Loading repositories from GitHub...</span>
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
        ) : repositories.length === 0 ? (
          <div className="state-box" role="status">
            <div className="state-box-message">
              <FolderGit2
                size={15}
                className="state-muted-icon"
                aria-hidden="true"
              />
              <span>
                No repositories are available for this GitHub App installation.
              </span>
            </div>
            {onRetry && (
              <button
                type="button"
                className="btn-secondary btn-compact"
                onClick={onRetry}
              >
                Refresh
              </button>
            )}
          </div>
        ) : (
          <div className="searchable-select">
            <button
              id={triggerId}
              type="button"
              className="select-trigger"
              disabled={disabled}
              onClick={() => {
                setIsOpen((prev) => !prev)
                setQuery('')
              }}
              aria-expanded={isOpen}
              aria-haspopup="listbox"
            >
              <span className="select-trigger-value">
                <FolderGit2
                  size={16}
                  className="select-leading-icon"
                  aria-hidden="true"
                />
                {selectedRepository ? (
                  <span className="repo-trigger-summary">
                    <span className="repo-name">
                      {selectedRepository.full_name}
                    </span>
                    <span className="repo-visibility-pill">
                      {selectedRepository.private ? 'Private' : 'Public'}
                    </span>
                  </span>
                ) : (
                  <span className="select-placeholder">
                    Choose a repository...
                  </span>
                )}
              </span>

              <ChevronDown
                size={16}
                className={
                  isOpen
                    ? 'select-chevron select-chevron--open'
                    : 'select-chevron'
                }
                aria-hidden="true"
              />
            </button>

            {isOpen && (
              <div
                className="dropdown-panel"
                role="dialog"
                aria-label="Repositories"
              >
                <div className="dropdown-search">
                  <Search
                    size={14}
                    className="dropdown-search-icon"
                    aria-hidden="true"
                  />
                  <label htmlFor={searchInputId} className="sr-only">
                    Search repositories
                  </label>
                  <input
                    ref={searchInputRef}
                    id={searchInputId}
                    type="text"
                    className="dropdown-search-input"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search by repository full name..."
                  />
                </div>

                <div
                  className="dropdown-list"
                  role="listbox"
                  aria-label="Repository list"
                >
                  {filteredRepositories.length === 0 ? (
                    <div className="dropdown-empty">
                      No repositories match "{query.trim()}".
                    </div>
                  ) : (
                    filteredRepositories.map((repo) => {
                      const isSelected = selectedRepository?.id === repo.id
                      return (
                        <button
                          key={repo.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={
                            isSelected
                              ? 'dropdown-option dropdown-option--selected'
                              : 'dropdown-option'
                          }
                          onClick={() => {
                            onSelectRepository(repo)
                            setIsOpen(false)
                            setQuery('')
                          }}
                        >
                          <div className="repo-option-main">
                            <span className="repo-name">{repo.full_name}</span>
                            <span className="repo-meta-tag">
                              {repo.private ? 'Private' : 'Public'} ·{' '}
                              {repo.default_branch}
                            </span>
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
    </section>
  )
}
