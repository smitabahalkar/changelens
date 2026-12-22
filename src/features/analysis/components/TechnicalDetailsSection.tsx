import { useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Code2,
} from 'lucide-react'
import { isRelativeImportPath } from '../services/impactPresentation.ts'
import type { ImpactAnalysisResult } from '../types/github.ts'
import { VisualDependencyImpact } from './VisualDependencyImpact.tsx'

export interface TechnicalDetailsSectionProps {
  result: ImpactAnalysisResult
}

/**
 * Expandable Technical Evidence section (collapsed by default) organized into:
 * 1. Dependency Overview (single tree with inline import evidence)
 * 2. Changed File Details (compact expandable rows)
 * 3. Analysis Coverage & Warnings
 */
export function TechnicalDetailsSection({
  result,
}: TechnicalDetailsSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [expandedChangedFiles, setExpandedChangedFiles] = useState<
    ReadonlySet<string>
  >(() => new Set())

  const additionalAffectedCount =
    result.analysisSummary.totalImpactedFilesCount ??
    result.impactedFiles.length

  const toggleChangedFile = (filename: string) => {
    setExpandedChangedFiles((prev) => {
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
    <div className="technical-details-card">
      <button
        type="button"
        className="technical-details-toggle"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
      >
        <span className="technical-toggle-left">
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
          <Code2 size={15} className="pr-file-icon" aria-hidden="true" />
          <span className="technical-toggle-title">Technical Evidence</span>
        </span>

        <span className="technical-toggle-meta">
          {result.changedFiles.length} changed · {additionalAffectedCount}{' '}
          affected · {result.dependencyRelationships.length} relationships ·{' '}
          {result.warnings.length}{' '}
          {result.warnings.length === 1 ? 'warning' : 'warnings'}
        </span>
      </button>

      {isExpanded && (
        <div className="technical-details-body">
          {/* 1. Dependency Overview */}
          <VisualDependencyImpact
            key={`viz-${result.headSha}-${result.pullNumber}`}
            result={result}
          />

          {/* 2. Changed File Details */}
          <div className="technical-block">
            <h4 className="technical-block-title">
              Changed File Details ({result.changedFiles.length})
            </h4>

            {result.changedFiles.length === 0 ? (
              <p className="technical-empty-note">
                No changed files returned for this pull request.
              </p>
            ) : (
              <ul className="pr-files-list">
                {result.changedFiles.map((file) => {
                  const isFileExpanded = expandedChangedFiles.has(file.filename)
                  const unresolvedRelativeCount = file.imports.filter(
                    (imp) =>
                      imp.resolvedPath === null &&
                      isRelativeImportPath(imp.importPath),
                  ).length

                  return (
                    <li key={file.filename} className="pr-file-item">
                      <button
                        type="button"
                        className="pr-file-toggle"
                        onClick={() => toggleChangedFile(file.filename)}
                        aria-expanded={isFileExpanded}
                      >
                        <span className="pr-file-left">
                          {isFileExpanded ? (
                            <ChevronDown
                              size={14}
                              className="pr-file-chevron"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronRight
                              size={14}
                              className="pr-file-chevron"
                              aria-hidden="true"
                            />
                          )}
                          <code className="pr-file-path">{file.filename}</code>
                        </span>

                        <span className="pr-file-meta">
                          <span className="file-change-badge">
                            {file.status}
                          </span>
                          <span
                            className={
                              file.analyzed
                                ? 'status-badge status-badge--success'
                                : 'status-badge status-badge--muted'
                            }
                          >
                            {file.analyzed ? 'AST scanned' : 'Skipped'}
                          </span>
                          <span className="technical-file-counts">
                            {file.exports.length}{' '}
                            {file.exports.length === 1 ? 'export' : 'exports'} ·{' '}
                            {file.imports.length}{' '}
                            {file.imports.length === 1 ? 'import' : 'imports'}
                            {unresolvedRelativeCount > 0
                              ? ` (${unresolvedRelativeCount} unresolved)`
                              : ''}
                          </span>
                        </span>
                      </button>

                      {isFileExpanded && (
                        <div className="technical-changed-body">
                          <p className="impact-item-meta">
                            <span className="impact-meta-label">
                              Source status:
                            </span>{' '}
                            {file.reason ??
                              (file.analyzed
                                ? `Retrieved and parsed at commit ${result.headSha.slice(0, 7)}.`
                                : 'Skipped from TypeScript AST analysis.')}
                          </p>

                          <p className="impact-item-meta">
                            <span className="impact-meta-label">Exports:</span>{' '}
                            {file.exports.length > 0 ? (
                              <code>
                                {file.exports
                                  .map((exp) => `${exp.name} (${exp.kind})`)
                                  .join(', ')}
                              </code>
                            ) : (
                              <span>None detected</span>
                            )}
                          </p>

                          <div className="technical-imports-block">
                            <span className="impact-item-meta">
                              <span className="impact-meta-label">
                                Imports ({file.imports.length}):
                              </span>{' '}
                              {file.imports.length === 0 && (
                                <span>None detected</span>
                              )}
                            </span>

                            {file.imports.length > 0 && (
                              <ul className="technical-import-lines">
                                {file.imports.map((imp, idx) => {
                                  const isUnresolvedRelative =
                                    imp.resolvedPath === null &&
                                    isRelativeImportPath(imp.importPath)

                                  return (
                                    <li
                                      key={`${file.filename}-${imp.line}-${idx}`}
                                      className="technical-import-entry"
                                    >
                                      <span className="evidence-line">
                                        L{imp.line}
                                      </span>
                                      <code>
                                        {imp.importStatement ?? imp.importPath}
                                      </code>
                                      {imp.resolvedPath ? (
                                        <span className="evidence-via">
                                          → <code>{imp.resolvedPath}</code>
                                        </span>
                                      ) : isUnresolvedRelative ? (
                                        <span className="unresolved-import-tag">
                                          Unresolved by analyzer at head commit
                                        </span>
                                      ) : (
                                        <span className="evidence-via">
                                          (External or path alias)
                                        </span>
                                      )}
                                    </li>
                                  )
                                })}
                              </ul>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* 3. Analysis Coverage & Warnings */}
          <div className="technical-block">
            <h4 className="technical-block-title">
              Analysis Coverage & Warnings
            </h4>

            {result.warnings.length > 0 && (
              <div className="impact-warnings" role="note">
                <div className="impact-warnings-title">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>Scan warnings ({result.warnings.length})</span>
                </div>
                <ul className="impact-warnings-list">
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="limitations-box">
              <p className="limitations-line">
                Scope: scanned{' '}
                <strong>
                  {result.analysisSummary.analyzedRepositoryTsFiles}
                </strong>{' '}
                TypeScript/TSX files at commit{' '}
                <code>{result.headSha.slice(0, 12)}</code>, tracing verified
                relative imports and re-exports up to{' '}
                <strong>
                  {result.analysisSummary.traversalDepthLimit ?? 5} hops
                </strong>
                .
              </p>
              <p className="limitations-line">
                Unresolved relative imports indicate modules not present or not
                locatable in the repository tree at the PR head commit (such as
                uncommitted local files, generated files, or ignored folders) —
                they do not automatically confirm a broken application import.
              </p>
              <p className="limitations-line">
                Unsupported paths: non-relative path aliases (such as{' '}
                <code>@/</code>), external npm packages, and runtime test
                execution are excluded from static dependency tracing.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
