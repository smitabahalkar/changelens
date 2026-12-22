import { useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
} from 'lucide-react'
import {
  buildDependencyTree,
  buildEmptyDependencyReason,
  formatImportedSymbols,
  getIndirectRelationships,
  getShortFileName,
  type DependencyTreeNode,
} from '../services/impactPresentation.ts'
import type { ImpactAnalysisResult } from '../types/github.ts'

export interface VisualDependencyImpactProps {
  result: ImpactAnalysisResult
}

function DependencyTreeBranch({
  node,
  pathKey,
  expandedNodeKeys,
  onToggleNodeEvidence,
}: {
  node: DependencyTreeNode
  pathKey: string
  expandedNodeKeys: ReadonlySet<string>
  onToggleNodeEvidence: (nodeKey: string) => void
}) {
  const roleLabel = node.isChangedFile
    ? node.depth === 0
      ? 'Changed file'
      : `Changed · ${node.depth} ${node.depth === 1 ? 'hop' : 'hops'}`
    : node.depth === 1
      ? 'Direct · 1 hop'
      : `Indirect · ${node.depth} hops`

  const nodeClass = node.isChangedFile
    ? 'tree-node-card tree-node-card--changed'
    : node.role === 'direct'
      ? 'tree-node-card tree-node-card--direct'
      : 'tree-node-card tree-node-card--indirect'

  const roleClass = node.isChangedFile
    ? 'tree-role-pill tree-role-pill--changed'
    : node.role === 'direct'
      ? 'tree-role-pill tree-role-pill--direct'
      : 'tree-role-pill tree-role-pill--indirect'

  const hasEvidence = node.depth > 0 && node.edgeEvidence.length > 0
  const isExpanded = expandedNodeKeys.has(pathKey)

  return (
    <li className="tree-branch-item">
      <div className="tree-node-line">
        {node.depth > 0 && (
          <CornerDownRight
            size={14}
            className="tree-branch-connector"
            aria-hidden="true"
          />
        )}
        <div className={nodeClass}>
          <span className={roleClass}>{roleLabel}</span>
          <span className="tree-node-short">
            {getShortFileName(node.filename)}
          </span>
          <code className="tree-node-full">{node.filename}</code>

          {hasEvidence && (
            <button
              type="button"
              className="tree-evidence-toggle"
              onClick={() => onToggleNodeEvidence(pathKey)}
              aria-expanded={isExpanded}
            >
              {isExpanded ? (
                <ChevronDown size={13} aria-hidden="true" />
              ) : (
                <ChevronRight size={13} aria-hidden="true" />
              )}
              <span>
                {isExpanded ? 'Hide' : 'Import'} evidence (
                {node.edgeEvidence.length})
              </span>
            </button>
          )}
        </div>
      </div>

      {hasEvidence && isExpanded && (
        <ul
          className="evidence-list tree-node-evidence-list"
          aria-label={`Import evidence for ${node.filename}`}
        >
          {node.edgeEvidence.map((rel, index) => (
            <li
              key={`${rel.sourceFile}-${rel.targetFile}-${rel.line}-${index}`}
              className="evidence-item"
            >
              <div className="evidence-route">
                <code className="evidence-target">{rel.sourceFile}</code>
                <span className="evidence-line">L{rel.line}</span>
                <ArrowRight
                  size={12}
                  className="evidence-arrow"
                  aria-hidden="true"
                />
                <code className="evidence-target">{rel.targetFile}</code>
                <span className="evidence-via">({rel.relationshipType})</span>
              </div>

              {rel.importStatement && (
                <code className="evidence-statement">
                  {rel.importStatement}
                </code>
              )}

              <div className="evidence-symbols">
                <span className="impact-meta-label">Symbols:</span>{' '}
                <code>{formatImportedSymbols(rel)}</code>
                {rel.isTypeOnly && (
                  <span className="type-only-tag">type-only</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {node.children.length > 0 && (
        <ul className="tree-children-list">
          {node.children.map((child) => (
            <DependencyTreeBranch
              key={`${pathKey}->${child.filename}`}
              node={child}
              pathKey={`${pathKey}->${child.filename}`}
              expandedNodeKeys={expandedNodeKeys}
              onToggleNodeEvidence={onToggleNodeEvidence}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

/**
 * Compact Dependency Overview showing changed files and their direct/indirect
 * downstream dependents in one tree with inline expandable import evidence.
 */
export function VisualDependencyImpact({
  result,
}: VisualDependencyImpactProps) {
  const [expandedNodeKeys, setExpandedNodeKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  )

  const indirectRelationships = getIndirectRelationships(result)
  const treeRoots = buildDependencyTree(result)
  const emptyReason = buildEmptyDependencyReason(result)

  const toggleNodeEvidence = (nodeKey: string) => {
    setExpandedNodeKeys((prev) => {
      const next = new Set(prev)
      if (next.has(nodeKey)) {
        next.delete(nodeKey)
      } else {
        next.add(nodeKey)
      }
      return next
    })
  }

  return (
    <div className="technical-block">
      <div className="impact-subsection-header">
        <div>
          <h4 className="technical-block-title">Dependency Overview</h4>
          <p className="impact-subsection-hint">
            Verified direct and indirect dependents starting from each changed
            file. Expand any relationship node to inspect import evidence.
          </p>
        </div>

        <div className="legend-row" aria-label="Dependency tree legend">
          <span className="legend-pill legend-pill--changed">
            Changed file
          </span>
          <span className="legend-pill legend-pill--direct">
            Direct (1 hop)
          </span>
          {indirectRelationships.length > 0 && (
            <span className="legend-pill legend-pill--indirect">
              Indirect (2+ hops)
            </span>
          )}
        </div>
      </div>

      {treeRoots.length === 0 ? (
        <div className="empty-impact-box" role="status">
          <p className="empty-impact-headline">{emptyReason.headline}</p>
          <p className="empty-impact-detail">{emptyReason.detail}</p>
        </div>
      ) : (
        <div className="dependency-tree-box">
          <ul className="tree-root-list" aria-label="Dependency overview tree">
            {treeRoots.map((root) => (
              <DependencyTreeBranch
                key={root.filename}
                node={root}
                pathKey={root.filename}
                expandedNodeKeys={expandedNodeKeys}
                onToggleNodeEvidence={toggleNodeEvidence}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
