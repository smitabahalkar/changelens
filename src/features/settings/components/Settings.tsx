import { useEffect, useState } from 'react'
import { Cpu, Info, Loader2, RefreshCw } from 'lucide-react'
import {
  fetchAppSettings,
  fetchGitHubRepositories,
} from '../../../services/githubApi.ts'
import { GitHubConnection } from '../../analysis/components/GitHubConnection.tsx'
import { executeAbortableRequest } from '../../analysis/services/asyncRequest.ts'
import type { AppSettingsResponse } from '../../analysis/types/github.ts'

const FALLBACK_APP_INFO = {
  name: 'ChangeLens',
  version: '1.0.0',
  description: 'Understand the impact of every code change before you merge.',
} as const

/**
 * Settings screen displaying live GitHub App integration status, safe backend
 * AI provider metadata, and ChangeLens application information.
 */
export function Settings() {
  const [repositoryCount, setRepositoryCount] = useState(0)
  const [isLoadingGitHub, setIsLoadingGitHub] = useState(true)
  const [githubError, setGithubError] = useState<string | null>(null)
  const [githubRefreshKey, setGithubRefreshKey] = useState(0)

  const [appSettings, setAppSettings] = useState<AppSettingsResponse | null>(
    null,
  )
  const [isLoadingSettings, setIsLoadingSettings] = useState(true)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [settingsRefreshKey, setSettingsRefreshKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    void executeAbortableRequest({
      signal: controller.signal,
      request: () => fetchGitHubRepositories(controller.signal),
      fallbackErrorMessage: 'Unable to verify GitHub App connection.',
      onSuccess: (repositories) => {
        setRepositoryCount(repositories.length)
        setGithubError(null)
        setIsLoadingGitHub(false)
      },
      onError: (message) => {
        setRepositoryCount(0)
        setGithubError(message)
        setIsLoadingGitHub(false)
      },
    })

    return () => {
      controller.abort()
    }
  }, [githubRefreshKey])

  useEffect(() => {
    const controller = new AbortController()

    void executeAbortableRequest({
      signal: controller.signal,
      request: () => fetchAppSettings(controller.signal),
      fallbackErrorMessage: 'Unable to retrieve backend AI configuration.',
      onSuccess: (settings) => {
        setAppSettings(settings)
        setSettingsError(null)
        setIsLoadingSettings(false)
      },
      onError: (message) => {
        setAppSettings(null)
        setSettingsError(message)
        setIsLoadingSettings(false)
      },
    })

    return () => {
      controller.abort()
    }
  }, [settingsRefreshKey])

  const handleRefreshGitHub = () => {
    setIsLoadingGitHub(true)
    setGithubError(null)
    setGithubRefreshKey((k) => k + 1)
  }

  const handleRefreshSettings = () => {
    setIsLoadingSettings(true)
    setSettingsError(null)
    setSettingsRefreshKey((k) => k + 1)
  }

  const aiConfig = appSettings?.ai ?? null
  const appInfo = appSettings?.app ?? FALLBACK_APP_INFO

  const aiBadgeClass = isLoadingSettings
    ? 'status-badge status-badge--muted'
    : settingsError
      ? 'status-badge status-badge--muted'
      : aiConfig?.configured
        ? 'status-badge status-badge--success'
        : 'status-badge status-badge--warning'

  const aiBadgeLabel = isLoadingSettings
    ? 'Checking'
    : settingsError
      ? 'Unavailable'
      : aiConfig?.configured
        ? 'Configured'
        : 'Not Configured'

  return (
    <div className="settings-page">
      <header className="page-header">
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">
          Review live backend integration status, AI analysis configuration, and
          application details.
        </p>
      </header>

      <div className="settings-stack">
        {/* 1. GitHub Integration (reuses live GitHubConnection component) */}
        <GitHubConnection
          isLoading={isLoadingGitHub}
          error={githubError}
          repositoryCount={repositoryCount}
          onRefresh={handleRefreshGitHub}
        />

        {/* 2. AI Configuration */}
        <section
          className="panel workflow-section settings-section"
          aria-labelledby="settings-ai-heading"
        >
          <div className="settings-section-header">
            <div className="settings-section-identity">
              <div className="github-icon-box" aria-hidden="true">
                <Cpu size={17} strokeWidth={1.85} />
              </div>
              <div className="github-copy">
                <div className="github-title-row">
                  <h2 id="settings-ai-heading" className="form-section-title">
                    AI Configuration
                  </h2>
                  <span className={aiBadgeClass}>
                    <span className="status-dot" aria-hidden="true" />
                    {aiBadgeLabel}
                  </span>
                </div>
                <p className="form-section-description">
                  Managed securely on the backend. API keys and credentials are
                  never exposed to the browser.
                </p>
              </div>
            </div>

            {settingsError && (
              <button
                type="button"
                className="btn-secondary"
                disabled={isLoadingSettings}
                onClick={handleRefreshSettings}
              >
                {isLoadingSettings ? (
                  <>
                    <Loader2
                      size={14}
                      className="spin-icon"
                      aria-hidden="true"
                    />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Retry</span>
                  </>
                )}
              </button>
            )}
          </div>

          {isLoadingSettings ? (
            <p className="settings-note">
              Checking backend AI provider configuration...
            </p>
          ) : settingsError ? (
            <p className="settings-note">
              Unable to retrieve AI provider information from the backend right
              now. Verify the API server is running and retry.
            </p>
          ) : aiConfig?.configured ? (
            <dl className="settings-kv-grid">
              <div className="settings-kv-item">
                <dt className="settings-kv-label">Provider</dt>
                <dd className="settings-kv-value">
                  {aiConfig.providerLabel ?? aiConfig.provider}
                </dd>
              </div>
              <div className="settings-kv-item">
                <dt className="settings-kv-label">Model</dt>
                <dd className="settings-kv-value settings-kv-value--mono">
                  {aiConfig.model}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="settings-note">
              No AI provider is currently configured on the backend. Static
              TypeScript dependency analysis remains available without AI
              credentials.
            </p>
          )}
        </section>

        {/* 3. Application Information */}
        <section
          className="panel workflow-section settings-section"
          aria-labelledby="settings-app-heading"
        >
          <div className="settings-section-identity">
            <div className="github-icon-box" aria-hidden="true">
              <Info size={17} strokeWidth={1.85} />
            </div>
            <div className="github-copy">
              <h2 id="settings-app-heading" className="form-section-title">
                Application Information
              </h2>
              <p className="form-section-description">{appInfo.description}</p>
            </div>
          </div>

          <dl className="settings-kv-grid">
            <div className="settings-kv-item">
              <dt className="settings-kv-label">Application</dt>
              <dd className="settings-kv-value">{appInfo.name}</dd>
            </div>
            <div className="settings-kv-item">
              <dt className="settings-kv-label">Version</dt>
              <dd className="settings-kv-value settings-kv-value--mono">
                v{appInfo.version}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  )
}
