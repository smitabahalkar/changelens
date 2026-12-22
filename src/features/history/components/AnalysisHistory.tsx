import { useState } from 'react'
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  GitPullRequest,
  Plus,
  Trash2,
} from 'lucide-react'
import { ImpactAnalysisResults } from '../../analysis/components/ImpactAnalysisResults.tsx'
import type { SavedAnalysisRecord } from '../../analysis/services/analysisHistory.ts'

export interface AnalysisHistoryProps {
  records: readonly SavedAnalysisRecord[]
  selectedRecordId?: string | null
  onSelectRecord?: (id: string | null) => void
  onDeleteRecord: (id: string) => void
  onNewAnalysis: () => void
  storageWarning?: string | null
}

function formatAnalyzedDate(isoTimestamp: string): string {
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

function formatImpactMeta(record: SavedAnalysisRecord): string {
  const changed = record.result.analysisSummary.totalChangedFiles
  const affected =
    record.result.analysisSummary.totalImpactedFilesCount ??
    record.result.impactedFiles.length
  const parts = [
    `${changed} changed`,
    `${affected} affected`,
  ]

  if (record.result.aiAnalysis?.status === 'completed') {
    const riskCount = record.result.aiAnalysis.risks.length
    parts.push(`${riskCount} ${riskCount === 1 ? 'AI risk' : 'AI risks'}`)
  }

  return parts.join(' · ')
}

/**
 * Displays locally persisted completed pull request analyses and allows
 * reopening any saved report inside the existing Impact Report UI.
 */
export function AnalysisHistory({
  records,
  selectedRecordId: controlledSelectedRecordId,
  onSelectRecord,
  onDeleteRecord,
  onNewAnalysis,
  storageWarning,
}: AnalysisHistoryProps) {
  const [uncontrolledSelectedId, setUncontrolledSelectedId] = useState<
    string | null
  >(null)

  const selectedRecordId =
    controlledSelectedRecordId !== undefined
      ? controlledSelectedRecordId
      : uncontrolledSelectedId

  const setSelectedRecordId = (id: string | null) => {
    if (onSelectRecord) {
      onSelectRecord(id)
    } else {
      setUncontrolledSelectedId(id)
    }
  }

  const selectedRecord =
    selectedRecordId !== null
      ? (records.find((record) => record.id === selectedRecordId) ?? null)
      : null

  const handleDelete = (id: string) => {
    if (selectedRecordId === id) {
      setSelectedRecordId(null)
    }
    onDeleteRecord(id)
  }

  if (selectedRecord) {
    return (
      <div className="analysis-history">
        <div className="history-detail-bar">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setSelectedRecordId(null)}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to History</span>
          </button>

          <div className="history-detail-meta">
            <span className="history-detail-title">
              #{selectedRecord.pullNumber} {selectedRecord.pullTitle}
            </span>
            <span className="history-detail-sub">
              {selectedRecord.repository} · Saved{' '}
              {formatAnalyzedDate(selectedRecord.analyzedAt)}
            </span>
          </div>

          <button
            type="button"
            className="btn-secondary history-delete-btn"
            onClick={() => handleDelete(selectedRecord.id)}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>

        <ImpactAnalysisResults
          key={selectedRecord.id}
          repositoryFullName={selectedRecord.repository}
          pullRequestNumber={selectedRecord.pullNumber}
          result={selectedRecord.result}
          isLoading={false}
          error={null}
        />
      </div>
    )
  }

  return (
    <div className="analysis-history">
      <header className="dashboard-header">
        <div className="dashboard-heading-group">
          <h1 className="page-title">Analysis History</h1>
          <p className="page-subtitle">
            Reopen completed pull request impact reports saved in this browser.
          </p>
        </div>

        <button
          type="button"
          className="btn-primary"
          onClick={onNewAnalysis}
        >
          <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
          <span>New Analysis</span>
        </button>
      </header>

      {storageWarning && (
        <div className="panel history-warning" role="status">
          <p className="form-section-description">{storageWarning}</p>
        </div>
      )}

      {records.length === 0 ? (
        <section
          className="panel history-empty"
          aria-labelledby="history-empty-heading"
        >
          <div className="history-empty-icon" aria-hidden="true">
            <Clock size={20} strokeWidth={1.75} />
          </div>
          <h2 id="history-empty-heading" className="history-empty-title">
            No saved analyses yet
          </h2>
          <p className="history-empty-description">
            Completed pull request analyses are automatically saved in this
            browser so you can review static dependencies and AI findings later.
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={onNewAnalysis}
          >
            <GitPullRequest size={15} aria-hidden="true" />
            <span>Run First Analysis</span>
          </button>
        </section>
      ) : (
        <div className="panel table-panel">
          <div className="table-scroll">
            <table className="analyses-table history-table">
              <thead>
                <tr>
                  <th scope="col">Pull Request</th>
                  <th scope="col">Summary</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="col-date">
                    Analyzed
                  </th>
                  <th scope="col" className="col-actions">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => {
                  const isFull = record.status === 'completed'
                  return (
                    <tr key={record.id}>
                      <td>
                        <div className="history-pr-cell">
                          <button
                            type="button"
                            className="history-pr-link"
                            onClick={() => setSelectedRecordId(record.id)}
                          >
                            <span className="history-pr-number">
                              #{record.pullNumber}
                            </span>
                            <span>{record.pullTitle}</span>
                          </button>
                          <span className="history-pr-repo">
                            {record.repository}
                            {record.headSha
                              ? ` · ${record.headSha.slice(0, 7)}`
                              : ''}
                          </span>
                        </div>
                      </td>
                      <td className="history-summary-cell">
                        {formatImpactMeta(record)}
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
                        {formatAnalyzedDate(record.analyzedAt)}
                      </td>
                      <td className="history-actions-cell">
                        <div className="history-row-actions">
                          <button
                            type="button"
                            className="btn-secondary history-open-btn"
                            onClick={() => setSelectedRecordId(record.id)}
                          >
                            <ExternalLink size={13} aria-hidden="true" />
                            <span>Open</span>
                          </button>
                          <button
                            type="button"
                            className="history-icon-delete-btn"
                            onClick={() => handleDelete(record.id)}
                            aria-label={`Delete analysis for ${record.repository} PR #${record.pullNumber}`}
                            title="Delete record"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
