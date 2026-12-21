import { useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Loader2,
} from 'lucide-react'
import {
  buildBeforeYouMergeChecks,
  buildImpactReportSummary,
  classifyPrScope,
  formatHopRangeLabel,
  getShortFileName,
  groupAffectedFiles,
} from '../services/impactPresentation.ts'
import type { ImpactAnalysisResult } from '../types/github.ts'
import { AiRiskAnalysisSection } from './AiRiskAnalysisSection.tsx'
import { TechnicalDetailsSection } from './TechnicalDetailsSection.tsx'

export interface ImpactAnalysisResultsProps {
  repositoryFullName?: string
  pullRequestNumber: number
  result: ImpactAnalysisResult | null
  isLoading: boolean
  error: string | null
  onRetry?: () => void
}

const MAX_DEFAULT_CHECKS = 3
const LARGE_PR_PREVIEW_COUNT = 3

/**
 * Adaptive Change Impact Report structured into:
 * 1. Quick Overview (always visible, compact across PR sizes)
 * 2. Important Findings (prioritized AI risks and regression tests)
 * 3. Technical Evidence (collapsed by default)
 */
export function ImpactAnalysisResults({
  repositoryFullName,
  pullRequestNumber,
  result,
  isLoading,
  error,
  onRetry,
}: ImpactAnalysisResultsProps) {
  const [showGroupedAffected, setShowGroupedAffected] = useState(false)
  const [showAllChecks, setShowAllChecks] = useState(false)

  const displayRepository = result?.repository ?? repositoryFullName ?? ''
  const summary = result ? buildImpactReportSummary(result) : null
  const mergeChecks = result ? buildBeforeYouMergeChecks(result) : []
  const prScope = result ? classifyPrScope(result) : 'small'
  const affectedGroups = result ? groupAffectedFiles(result) : []

  const additionalAffectedCount = result
    ? (result.analysisSummary.totalImpactedFilesCount ??
      result.impactedFiles.length)
    : 0

  const visibleChecks = showAllChecks
    ? mergeChecks
    : mergeChecks.slice(0, MAX_DEFAULT_CHECKS)

  const statusBadge = isLoading ? (
    <span className="status-badge status-badge--muted">
      <Loader2 size={12} className="spin-icon" aria-hidden="true" />
      <span>Analyzing</span>
    </span>
  ) : error ? (
    <span className="status-badge status-badge--error">
      <AlertCircle size={12} aria-hidden="true" />
      <span>Failed</span>
    </span>
  ) : result ? (
    <span className="status-badge status-badge--success">
      <CheckCircle2 size={12} aria-hidden="true" />
      <span>Completed</span>
    </span>
  ) : null

  return (
    <section
      className="panel workflow-section"
      aria-labelledby="change-impact-report-heading"
    >
      {/* 1. Quick Overview Header */}
      <header className="report-header">
        <div className="report-header-main">
          <h2 id="change-impact-report-heading" className="report-title">
            Change Impact Report
          </h2>
          <p className="report-context">
            {displayRepository ? (
              <>
                <span className="report-repo">{displayRepository}</span>
                <span className="report-sep" aria-hidden="true">
                  ·
                </span>
              </>
            ) : null}
            <span>PR #{pullRequestNumber}</span>
          </p>
        </div>

        <div className="report-header-badges">
          {statusBadge}
          {result && !isLoading && !error && (
            <span
              className="status-badge status-badge--muted report-sha-badge"
              title={`Head commit ${result.headSha}`}
            >
              <GitBranch size={12} aria-hidden="true" />
              <code>{result.headSha.slice(0, 7)}</code>
            </span>
          )}
        </div>
      </header>

      {isLoading ? (
        <div className="state-box" role="status">
          <div className="state-box-message">
            <Loader2 size={15} className="spin-icon" aria-hidden="true" />
            <span>
              Analyzing dependencies and behavioral risks for PR #
              {pullRequestNumber}...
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
      ) : !result || !summary ? null : (
        <div className="impact-results-body">
          {/* 1. Quick Overview (Always Visible & Compact) */}
          <div className="impact-summary-grid">
            <div className="impact-metric-box">
              <span className="impact-metric-label">Changed files</span>
              <span className="impact-metric-value">
                {result.analysisSummary.totalChangedFiles}
              </span>
              <span className="impact-metric-sub">
                {result.analysisSummary.analyzedChangedTsFiles} TS/TSX analyzed
              </span>
            </div>

            <div className="impact-metric-box">
              <span className="impact-metric-label">
                Additional affected files
              </span>
              <span className="impact-metric-value impact-metric-value--accent">
                {additionalAffectedCount}
              </span>
              <span className="impact-metric-sub">
                Unique downstream dependents
              </span>
            </div>
          </div>

          <div className="report-summary-card">
            <p className="report-summary-headline">{summary.headline}</p>
            <p className="report-summary-detail">{summary.detail}</p>
          </div>

          {/* Large PR compact preview with expandable grouped affected files */}
          {prScope === 'large' && result.impactedFiles.length > 0 && (
            <div className="overview-grouped-box">
              <div className="overview-grouped-top">
                <div className="overview-grouped-preview">
                  <span className="impact-meta-label">Affected preview:</span>{' '}
                  <code>
                    {result.impactedFiles
                      .slice(0, LARGE_PR_PREVIEW_COUNT)
                      .map((f) => getShortFileName(f.filename))
                      .join(', ')}
                  </code>
                  {result.impactedFiles.length > LARGE_PR_PREVIEW_COUNT && (
                    <span className="overview-more-count">
                      {' '}
                      +{result.impactedFiles.length - LARGE_PR_PREVIEW_COUNT}{' '}
                      more
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="evidence-toggle-btn"
                  onClick={() => setShowGroupedAffected((prev) => !prev)}
                  aria-expanded={showGroupedAffected}
                >
                  {showGroupedAffected ? (
                    <ChevronDown size={14} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} aria-hidden="true" />
                  )}
                  <span>
                    {showGroupedAffected ? 'Hide' : 'Expand'} grouped files (
                    {additionalAffectedCount})
                  </span>
                </button>
              </div>

              {showGroupedAffected && (
                <div className="overview-groups-list">
                  {affectedGroups.map((group) => (
                    <div key={group.id} className="overview-group-block">
                      <span className="overview-group-label">
                        {group.label}
                      </span>
                      <ul className="overview-group-items">
                        {group.files.map((file) => (
                          <li key={file.filename} className="overview-group-item">
                            <code>{file.filename}</code>
                            <span className="status-badge status-badge--muted">
                              {formatHopRangeLabel(file)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Concise Before You Merge */}
          <div className="impact-subsection">
            <div className="impact-subsection-header">
              <div>
                <h3 className="impact-subsection-title">Before You Merge</h3>
                <p className="impact-subsection-hint">
                  Actionable review checks based on detected risks and
                  integration findings.
                </p>
              </div>
              {mergeChecks.length > 0 && (
                <span className="finding-tag finding-tag--suggestion">
                  {mergeChecks.length}{' '}
                  {mergeChecks.length === 1 ? 'check' : 'checks'}
                </span>
              )}
            </div>

            {mergeChecks.length === 0 ? (
              <div className="empty-impact-box" role="status">
                <p className="empty-impact-headline">
                  No actionable merge checks flagged.
                </p>
                <p className="empty-impact-detail">
                  {result.aiAnalysis?.status === 'completed'
                    ? 'No behavioral risks or broken references require extra verification beyond standard code review.'
                    : 'No broken references or scan coverage issues detected from static evidence. Review the PR diff manually where AI analysis is unavailable.'}
                </p>
              </div>
            ) : (
              <>
                <ul className="review-checklist">
                  {visibleChecks.map((check) => (
                    <li key={check.id} className="review-checklist-item">
                      <div className="review-item-top">
                        <span className="review-item-title">{check.title}</span>
                      </div>
                      <p className="review-item-reason">{check.detail}</p>
                    </li>
                  ))}
                </ul>

                {mergeChecks.length > MAX_DEFAULT_CHECKS && (
                  <button
                    type="button"
                    className="evidence-toggle-btn"
                    onClick={() => setShowAllChecks((prev) => !prev)}
                    aria-expanded={showAllChecks}
                  >
                    {showAllChecks ? (
                      <ChevronDown size={14} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={14} aria-hidden="true" />
                    )}
                    <span>
                      {showAllChecks
                        ? 'Show fewer checks'
                        : `Show all ${mergeChecks.length} checks`}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>

          {/* 2. Important Findings */}
          <AiRiskAnalysisSection
            key={`ai-${result.headSha}-${result.pullNumber}`}
            aiAnalysis={result.aiAnalysis}
            onRetry={onRetry}
          />

          {/* 3. Technical Evidence (Collapsed by Default) */}
          <TechnicalDetailsSection
            key={`tech-${result.headSha}-${result.pullNumber}`}
            result={result}
          />
        </div>
      )}
    </section>
  )
}
