import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, LogOut } from 'lucide-react'
import type { GitHubAccount } from '../types/github.ts'

export interface GitHubConnectionProps {
  connectedAccount: GitHubAccount | null
  availableAccounts: readonly GitHubAccount[]
  isConnecting: boolean
  onConnect: (account: GitHubAccount) => void
  onDisconnect: () => void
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
 * Section 1: Mock GitHub account connection bar with connected/disconnected
 * state and account switching controls.
 */
export function GitHubConnection({
  connectedAccount,
  availableAccounts,
  isConnecting,
  onConnect,
  onDisconnect,
}: GitHubConnectionProps) {
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isAccountMenuOpen) return

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsAccountMenuOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAccountMenuOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [isAccountMenuOpen])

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
                GitHub Account
              </h2>
              <span
                className={
                  connectedAccount
                    ? 'status-badge status-badge--success'
                    : 'status-badge status-badge--muted'
                }
              >
                <span className="status-dot" aria-hidden="true" />
                {connectedAccount ? 'Connected' : 'Disconnected'}
              </span>
            </div>

            {connectedAccount ? (
              <p className="github-account-meta">
                Signed in as{' '}
                <strong className="account-handle">
                  @{connectedAccount.username}
                </strong>{' '}
                <span className="account-separator">·</span>{' '}
                {connectedAccount.displayName} ({connectedAccount.workspaceLabel})
              </p>
            ) : (
              <p className="form-section-description">
                Connect your GitHub account to browse repositories and open pull
                requests.
              </p>
            )}
          </div>
        </div>

        <div className="github-actions" ref={menuRef}>
          {connectedAccount ? (
            <div className="account-switcher">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setIsAccountMenuOpen((open) => !open)}
                aria-expanded={isAccountMenuOpen}
                aria-haspopup="menu"
              >
                <span>Change Account</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>

              {isAccountMenuOpen && (
                <div
                  className="dropdown-panel account-menu"
                  role="menu"
                  aria-label="Switch GitHub account"
                >
                  <div className="dropdown-section-label">Mock Accounts</div>
                  {availableAccounts.map((account) => {
                    const isCurrent = account.id === connectedAccount.id
                    return (
                      <button
                        key={account.id}
                        type="button"
                        role="menuitem"
                        className={
                          isCurrent
                            ? 'dropdown-option dropdown-option--selected'
                            : 'dropdown-option'
                        }
                        onClick={() => {
                          setIsAccountMenuOpen(false)
                          if (!isCurrent) {
                            onConnect(account)
                          }
                        }}
                      >
                        <div className="account-option-main">
                          <span className="account-option-avatar">
                            {account.avatarInitials}
                          </span>
                          <div className="account-option-text">
                            <span className="dropdown-option-title">
                              {account.displayName}
                            </span>
                            <span className="dropdown-option-sub">
                              @{account.username} · {account.workspaceLabel}
                            </span>
                          </div>
                        </div>
                        {isCurrent && (
                          <Check
                            size={14}
                            className="option-check-icon"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    )
                  })}

                  <div className="dropdown-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    className="dropdown-option dropdown-option--danger"
                    onClick={() => {
                      setIsAccountMenuOpen(false)
                      onDisconnect()
                    }}
                  >
                    <span className="disconnect-label">
                      <LogOut size={14} aria-hidden="true" />
                      Disconnect GitHub
                    </span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="btn-primary"
              disabled={isConnecting}
              onClick={() => onConnect(availableAccounts[0])}
            >
              {isConnecting ? (
                <>
                  <Loader2
                    size={15}
                    className="spin-icon"
                    aria-hidden="true"
                  />
                  <span>Connecting...</span>
                </>
              ) : (
                <span>Connect GitHub</span>
              )}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
