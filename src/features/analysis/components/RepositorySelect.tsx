import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, FolderGit2, Search } from 'lucide-react'
import type { GitHubRepository } from '../types/github.ts'

export interface RepositorySelectProps {
  repositories: readonly GitHubRepository[]
  selectedRepository: GitHubRepository | null
  onSelectRepository: (repository: GitHubRepository) => void
  disabled?: boolean
}

/**
 * Section 2: Searchable repository dropdown displaying repository owner and name.
 */
export function RepositorySelect({
  repositories,
  selectedRepository,
  onSelectRepository,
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
    return (
      repo.name.toLowerCase().includes(normalizedQuery) ||
      repo.owner.toLowerCase().includes(normalizedQuery) ||
      repo.fullName.toLowerCase().includes(normalizedQuery)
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
                <span className="repo-name-display">
                  <span className="repo-owner">{selectedRepository.owner} /</span>{' '}
                  <span className="repo-name">{selectedRepository.name}</span>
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
                isOpen ? 'select-chevron select-chevron--open' : 'select-chevron'
              }
              aria-hidden="true"
            />
          </button>

          {isOpen && (
            <div className="dropdown-panel" role="dialog" aria-label="Repositories">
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
                  placeholder="Search by repository name or owner..."
                />
              </div>

              <div className="dropdown-list" role="listbox" aria-label="Repository list">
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
                          <span className="repo-name-display">
                            <span className="repo-owner">{repo.owner} /</span>{' '}
                            <span className="repo-name">{repo.name}</span>
                          </span>
                          <span className="repo-meta-tag">
                            {repo.language} · {repo.isPrivate ? 'Private' : 'Public'}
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
      </div>
    </section>
  )
}
