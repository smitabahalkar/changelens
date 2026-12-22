import { Clock, ExternalLink, GitPullRequest } from 'lucide-react'
import type { SavedAnalysisRecord } from '../../analysis/services/analysisHistory.ts'

export interface RecentAnalysesProps {
  records: readonly SavedAnalysisRecord[]
  onOpenAnalysis: (recordId: string) => void
  onNewAnalysis: () => void
}

const MAX_DASHBOARD_RECENT_COUNT = 5

function formatRecentDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp)
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed)
}

/**
 * Compact table displaying the most recent saved change-impact analyses
 * from browser localStorage, with direct navigation to reopen any report.
 */
export function RecentAnalyses({
  records,
  onOpenAnalysis,
  onNewAnalysis,
}: RecentAnalysesProps) {
  const recentRecords = records.slice(0, MAX_DASHBOARD_RECENT_COUNT)

  return (
    <section
      className="recent-analyses"
      aria-labelledby="recent-analyses-heading"
    >
      <div className="section-header">
        <h2 id="recent-analyses-heading" className="section-title">
          Recent Analyses
        </h2>
      </div>

      {recentRecords.length === 0 ? (
        <div className="panel history-empty">
          <div className="history-empty-icon" aria-hidden="true">
            <Clock size={18} strokeWidth={1.75} />
          </div>
          <h3 className="history-empty-title">No recent analyses yet</h3>
          <p className="history-empty-description">
            Run a pull request impact analysis and your completed reports will
            appear here for quick access.
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={onNewAnalysis}
          >
            <GitPullRequest size={14} aria-hidden="true" />
            <span>Start New Analysis</span>
          </button>
        </div>
      ) : (
        <div className="panel table-panel">
          <div className="table-scroll">
            <table className="analyses-table">
              <thead>
                <tr>
                  <th scope="col">Pull Request</th>
                  <th scope="col" className="col-numeric">
                    Changed files
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col" className="col-date">
                    Analyzed
                  </th>
                  <th scope="col" className="col-actions">
                    Report
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentRecords.map((record) => {
                  const isFull = record.status === 'completed'
                  return (
                    <tr key={record.id}>
                      <td>
                        <div className="history-pr-cell">
                          <button
                            type="button"
                            className="history-pr-link"
                            onClick={() => onOpenAnalysis(record.id)}
                          >
                            <span className="history-pr-number">
                              #{record.pullNumber}
                            </span>
                            <span>{record.pullTitle}</span>
                          </button>
                          <span className="history-pr-repo">
                            {record.repository}
                          </span>
                        </div>
                      </td>
                      <td className="cell-files">
                        {record.result.analysisSummary.totalChangedFiles}
                      </td>
                      <td>
                        <span
                          className={
                            isFull
                              ? 'status-badge status-badge--success'
                              : 'status-badge status-badge--warning'
                          }
                        >
                          <span className="status-dot" aria-hidden="true" />
                          {isFull ? 'Completed' : 'Static Only'}
                        </span>
                      </td>
                      <td className="cell-date">
                        {formatRecentDate(record.analyzedAt)}
                      </td>
                      <td className="history-actions-cell">
                        <button
                          type="button"
                          className="btn-secondary history-open-btn"
                          onClick={() => onOpenAnalysis(record.id)}
                        >
                          <ExternalLink size={13} aria-hidden="true" />
                          <span>Open</span>
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
