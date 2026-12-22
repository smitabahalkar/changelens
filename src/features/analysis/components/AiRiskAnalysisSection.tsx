import { useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Info,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import type {
  AiAnalysisResult,
  AiRiskItem,
  ConfidenceLevel,
  RiskSeverity,
} from '../types/github.ts'

export interface AiRiskAnalysisSectionProps {
  aiAnalysis?: AiAnalysisResult
  onRetry?: () => void
}

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
}

const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
}

const SEVERITY_BADGE_CLASS: Record<RiskSeverity, string> = {
  High: 'severity-pill severity-pill--high',
  Medium: 'severity-pill severity-pill--medium',
  Low: 'severity-pill severity-pill--low',
}

function RiskItemCard({
  risk,
  isExpanded,
  onToggleEvidence,
}: {
  risk: AiRiskItem
  isExpanded: boolean
  onToggleEvidence: (riskId: string) => void
}) {
  return (
    <li className="impact-list-item">
      <div className="impact-item-header">
        <span className="ai-risk-title">{risk.title}</span>

        <div className="impact-item-badges">
          <span className={SEVERITY_BADGE_CLASS[risk.riskLevel]}>
            {risk.riskLevel} risk
          </span>
          <span className="status-badge status-badge--muted">
            {risk.confidence} confidence
          </span>
        </div>
      </div>

      <p className="impact-reason-text">{risk.description}</p>
      <p className="impact-item-meta">
        <span className="impact-meta-label">Why it matters:</span>{' '}
        {risk.rationale}
      </p>

      {risk.affectedFiles.length > 0 && (
        <p className="impact-item-meta">
          <span className="impact-meta-label">Affected files:</span>{' '}
          <code>{risk.affectedFiles.join(', ')}</code>
        </p>
      )}

      {risk.evidence.length > 0 && (
        <div className="evidence-toggle-row">
          <button
            type="button"
            className="evidence-toggle-btn"
            onClick={() => onToggleEvidence(risk.id)}
            aria-expanded={isExpanded}
          >
            {isExpanded ? (
              <ChevronDown size={14} aria-hidden="true" />
            ) : (
              <ChevronRight size={14} aria-hidden="true" />
            )}
            <span>
              {isExpanded ? 'Hide' : 'View'} code evidence (
              {risk.evidence.length})
            </span>
          </button>
        </div>
      )}

      {isExpanded && risk.evidence.length > 0 && (
        <ul className="evidence-list">
          {risk.evidence.map((ev, idx) => (
            <li key={`${risk.id}-ev-${idx}`} className="evidence-item">
              <div className="evidence-route">
                <code className="evidence-target">{ev.file}</code>
                {typeof ev.line === 'number' && (
                  <span className="evidence-line">L{ev.line}</span>
                )}
              </div>
              <code className="evidence-statement">{ev.snippet}</code>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/**
 * Displays prioritized, evidence-backed AI behavioral risks and specific
 * regression test recommendations. High and Medium findings are always kept
 * visible while lower-priority items may expand on demand without discarding data.
 */
export function AiRiskAnalysisSection({
  aiAnalysis,
  onRetry,
}: AiRiskAnalysisSectionProps) {
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const [showLowRisks, setShowLowRisks] = useState(false)
  const [showAllTests, setShowAllTests] = useState(false)

  if (!aiAnalysis) {
    return null
  }

  const toggleEvidence = (riskId: string) => {
    setExpandedEvidenceIds((prev) => {
      const next = new Set(prev)
      if (next.has(riskId)) {
        next.delete(riskId)
      } else {
        next.add(riskId)
      }
      return next
    })
  }

  const sortedRisks = [...aiAnalysis.risks].sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.riskLevel] - SEVERITY_RANK[b.riskLevel]
    if (sevDiff !== 0) return sevDiff
    return CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence]
  })

  const highAndMediumRisks = sortedRisks.filter(
    (risk) => risk.riskLevel === 'High' || risk.riskLevel === 'Medium',
  )
  const lowRisks = sortedRisks.filter((risk) => risk.riskLevel === 'Low')
  const collapseLowRisks =
    lowRisks.length > 0 &&
    (highAndMediumRisks.length > 0 || lowRisks.length > 2)

  const visiblePrimaryRisks = collapseLowRisks
    ? highAndMediumRisks
    : sortedRisks

  const sortedTests = [...aiAnalysis.regressionTests].sort(
    (a, b) => SEVERITY_RANK[a.priority] - SEVERITY_RANK[b.priority],
  )
  const maxVisibleTests = 3
  const hasCollapsedTests = sortedTests.length > maxVisibleTests && !showAllTests
  const visibleTests = hasCollapsedTests
    ? sortedTests.slice(0, maxVisibleTests)
    : sortedTests

  return (
    <div className="ai-analysis-section">
      <div className="impact-subsection-header">
        <div>
          <h3 className="impact-subsection-title">
            <Sparkles size={14} className="ai-accent-icon" aria-hidden="true" />
            <span>Important Findings</span>
          </h3>
          <p className="impact-subsection-hint">
            Evidence-backed behavioral risks and regression tests — separate
            from static facts.
          </p>
        </div>

        <span className="finding-tag finding-tag--suggestion">AI-inferred</span>
      </div>

      {aiAnalysis.status === 'not_configured' ? (
        <div className="empty-impact-box" role="status">
          <p className="empty-impact-headline">
            AI behavioral analysis is unavailable.
          </p>
          <p className="empty-impact-detail">
            {aiAnalysis.summary} Static dependency findings remain available in
            Technical Evidence.
          </p>
        </div>
      ) : aiAnalysis.status === 'skipped' ? (
        <div className="empty-impact-box" role="status">
          <p className="empty-impact-headline">
            AI behavioral analysis was skipped.
          </p>
          <p className="empty-impact-detail">
            {aiAnalysis.insufficientEvidenceNote || aiAnalysis.summary} Static
            dependency findings remain available in Technical Evidence.
          </p>
        </div>
      ) : aiAnalysis.status === 'error' ? (
        <div className="state-box state-box--error" role="alert">
          <div className="state-box-message">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>
              {aiAnalysis.errorMessage ||
                "AI analysis couldn't produce sufficiently supported findings. Static dependency analysis is available, but behavioral risk assessment is incomplete."}
            </span>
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
      ) : sortedRisks.length === 0 && sortedTests.length === 0 ? (
        <div className="empty-impact-box" role="status">
          <p className="empty-impact-headline">
            AI analysis completed — no significant behavioral risks found.
          </p>
          <p className="empty-impact-detail">
            {aiAnalysis.insufficientEvidenceNote || aiAnalysis.summary}
          </p>
        </div>
      ) : (
        <div className="ai-completed-body">
          <div className="ai-summary-box">
            <div className="ai-summary-top">
              <p className="ai-summary-text">{aiAnalysis.summary}</p>
              {aiAnalysis.model && (
                <span className="type-only-tag">
                  {aiAnalysis.provider} · {aiAnalysis.model}
                </span>
              )}
            </div>
            {aiAnalysis.insufficientEvidenceNote && (
              <p className="ai-insufficient-note">
                <Info size={13} aria-hidden="true" />
                <span>{aiAnalysis.insufficientEvidenceNote}</span>
              </p>
            )}
          </div>

          {sortedRisks.length > 0 ? (
            <div className="impact-subsection">
              <div className="impact-subsection-header">
                <h4 className="technical-block-title ai-subhead">
                  <ShieldAlert size={14} aria-hidden="true" />
                  <span>Potential Behavioral Risks ({sortedRisks.length})</span>
                </h4>
              </div>

              {visiblePrimaryRisks.length > 0 && (
                <ul className="impact-list">
                  {visiblePrimaryRisks.map((risk) => (
                    <RiskItemCard
                      key={risk.id}
                      risk={risk}
                      isExpanded={expandedEvidenceIds.has(risk.id)}
                      onToggleEvidence={toggleEvidence}
                    />
                  ))}
                </ul>
              )}

              {collapseLowRisks && (
                <div className="adaptive-expand-group">
                  <button
                    type="button"
                    className="evidence-toggle-btn"
                    onClick={() => setShowLowRisks((prev) => !prev)}
                    aria-expanded={showLowRisks}
                  >
                    {showLowRisks ? (
                      <ChevronDown size={14} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={14} aria-hidden="true" />
                    )}
                    <span>
                      {showLowRisks ? 'Hide' : 'Show'} lower-priority findings (
                      {lowRisks.length})
                    </span>
                  </button>

                  {showLowRisks && (
                    <ul className="impact-list">
                      {lowRisks.map((risk) => (
                        <RiskItemCard
                          key={risk.id}
                          risk={risk}
                          isExpanded={expandedEvidenceIds.has(risk.id)}
                          onToggleEvidence={toggleEvidence}
                        />
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="empty-impact-box" role="status">
              <p className="empty-impact-headline">
                AI analysis completed — no significant behavioral risks found.
              </p>
              <p className="empty-impact-detail">
                Only targeted regression verification checks were flagged from
                the available evidence.
              </p>
            </div>
          )}

          {sortedTests.length > 0 && (
            <div className="impact-subsection">
              <div className="impact-subsection-header">
                <h4 className="technical-block-title ai-subhead">
                  <FlaskConical size={14} aria-hidden="true" />
                  <span>
                    Recommended Regression Tests ({sortedTests.length})
                  </span>
                </h4>
                <span className="finding-tag finding-tag--suggestion">
                  Recommended · Not executed
                </span>
              </div>

              <ul className="impact-list">
                {visibleTests.map((testItem) => (
                  <li key={testItem.id} className="impact-list-item">
                    <div className="impact-item-header">
                      <span className="ai-risk-title">{testItem.title}</span>
                      <span className={SEVERITY_BADGE_CLASS[testItem.priority]}>
                        {testItem.priority} priority
                      </span>
                    </div>

                    {testItem.targetFiles.length > 0 && (
                      <p className="impact-item-meta">
                        <span className="impact-meta-label">Target files:</span>{' '}
                        <code>{testItem.targetFiles.join(', ')}</code>
                      </p>
                    )}

                    <p className="impact-item-meta">
                      <span className="impact-meta-label">What to test:</span>{' '}
                      {testItem.behaviorToTest}
                    </p>

                    <p className="impact-item-meta">
                      <span className="impact-meta-label">
                        Expected result:
                      </span>{' '}
                      {testItem.expectedResult}
                    </p>

                    {testItem.relatedRiskTitle && (
                      <p className="impact-item-note">
                        Addresses: {testItem.relatedRiskTitle}
                      </p>
                    )}
                  </li>
                ))}
              </ul>

              {sortedTests.length > maxVisibleTests && (
                <button
                  type="button"
                  className="evidence-toggle-btn"
                  onClick={() => setShowAllTests((prev) => !prev)}
                  aria-expanded={showAllTests}
                >
                  {showAllTests ? (
                    <ChevronDown size={14} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} aria-hidden="true" />
                  )}
                  <span>
                    {showAllTests
                      ? 'Show fewer regression tests'
                      : `Show all ${sortedTests.length} regression tests`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
