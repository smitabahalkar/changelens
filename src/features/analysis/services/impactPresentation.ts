import type {
  AnalyzedChangedFile,
  DependencyChain,
  DependencyRelationship,
  ImpactAnalysisResult,
  ImpactedFile,
} from '../types/github.ts'

export interface MergeVerificationCheck {
  id: string
  title: string
  detail: string
  sourceFile?: string
  line?: number
}

export type PrScope = 'small' | 'medium' | 'large'

export interface AffectedFileGroup {
  id: string
  label: string
  files: ImpactedFile[]
}

export function classifyPrScope(result: ImpactAnalysisResult): PrScope {
  const changedCount = result.analysisSummary.totalChangedFiles
  const affectedCount =
    result.analysisSummary.totalImpactedFilesCount ?? result.impactedFiles.length

  if (changedCount >= 6 || affectedCount >= 9) {
    return 'large'
  }
  if (changedCount <= 2 && affectedCount <= 2) {
    return 'small'
  }
  return 'medium'
}

export function groupAffectedFiles(
  result: ImpactAnalysisResult,
): AffectedFileGroup[] {
  const direct = result.impactedFiles.filter(
    (file) => (file.minDepth ?? file.depth ?? 1) === 1,
  )
  const indirect = result.impactedFiles.filter(
    (file) => (file.minDepth ?? file.depth ?? 1) >= 2,
  )

  const groups: AffectedFileGroup[] = []
  if (direct.length > 0) {
    groups.push({
      id: 'direct',
      label: `Direct dependents (${direct.length})`,
      files: direct,
    })
  }
  if (indirect.length > 0) {
    groups.push({
      id: 'indirect',
      label: `Indirect dependents (${indirect.length})`,
      files: indirect,
    })
  }
  return groups
}

export interface DependencyTreeNode {
  filename: string
  role: 'changed' | 'direct' | 'indirect'
  depth: number
  isChangedFile: boolean
  edgeEvidence: DependencyRelationship[]
  children: DependencyTreeNode[]
}

export function isRelativeImportPath(importPath: string): boolean {
  const clean = importPath.trim()
  return (
    clean === '.' ||
    clean === '..' ||
    clean.startsWith('./') ||
    clean.startsWith('../')
  )
}

export interface RelationshipChainItem {
  id: string
  targetFilename: string
  changedFile: string
  hopCount: number
  relationshipKind: 'direct' | 'indirect'
  isChangedToChanged: boolean
  dependencyPath: string[]
  evidence: DependencyRelationship[]
}

export function getShortFileName(filePath: string): string {
  const parts = filePath.split('/')
  return parts[parts.length - 1] || filePath
}

export function formatDependencyPathShort(
  pathSegments: readonly string[],
): string {
  return pathSegments.map(getShortFileName).join(' → ')
}

export function formatHopRangeLabel(impacted: ImpactedFile): string {
  const chains = getImpactedFileChains(impacted)
  if (chains.length === 0) {
    const d = impacted.depth ?? 1
    return `${d} ${d === 1 ? 'hop' : 'hops'}`
  }

  const hops = chains.map((chain) => chain.hopCount)
  const min = Math.min(...hops)
  const max = Math.max(...hops)

  if (min === max) {
    return `${min} ${min === 1 ? 'hop' : 'hops'}`
  }
  return `${min}–${max} hops`
}

export function getImpactedFileChains(
  impacted: ImpactedFile,
): DependencyChain[] {
  if (Array.isArray(impacted.chains) && impacted.chains.length > 0) {
    return impacted.chains
  }

  const depth = impacted.depth ?? 1
  const pathSegments = impacted.dependencyPath ?? [
    ...impacted.dependsOn.slice(0, 1),
    impacted.filename,
  ]
  return [
    {
      changedFile: pathSegments[0] ?? impacted.dependsOn[0] ?? '',
      hopCount: depth,
      relationshipKind: depth === 1 ? 'direct' : 'indirect',
      dependencyPath: pathSegments,
      evidence: impacted.evidence ?? [],
    },
  ]
}

export function getDirectRelationships(
  result: ImpactAnalysisResult,
): RelationshipChainItem[] {
  const items: RelationshipChainItem[] = []

  for (const chain of result.changedFileDependencies ?? []) {
    if (chain.hopCount !== 1) continue
    const targetFile =
      chain.dependencyPath[chain.dependencyPath.length - 1] ?? ''
    items.push({
      id: `changed-${chain.changedFile}->${targetFile}`,
      targetFilename: targetFile,
      changedFile: chain.changedFile,
      hopCount: 1,
      relationshipKind: 'direct',
      isChangedToChanged: true,
      dependencyPath: chain.dependencyPath,
      evidence: chain.evidence,
    })
  }

  for (const impacted of result.impactedFiles) {
    for (const chain of getImpactedFileChains(impacted)) {
      if (chain.hopCount !== 1) continue
      items.push({
        id: `direct-${chain.changedFile}->${impacted.filename}`,
        targetFilename: impacted.filename,
        changedFile: chain.changedFile,
        hopCount: 1,
        relationshipKind: 'direct',
        isChangedToChanged: false,
        dependencyPath: chain.dependencyPath,
        evidence: chain.evidence,
      })
    }
  }

  return items
}

export function getIndirectRelationships(
  result: ImpactAnalysisResult,
): RelationshipChainItem[] {
  const items: RelationshipChainItem[] = []

  for (const chain of result.changedFileDependencies ?? []) {
    if (chain.hopCount < 2) continue
    const targetFile =
      chain.dependencyPath[chain.dependencyPath.length - 1] ?? ''
    items.push({
      id: `changed-indirect-${chain.changedFile}->${targetFile}-${chain.hopCount}`,
      targetFilename: targetFile,
      changedFile: chain.changedFile,
      hopCount: chain.hopCount,
      relationshipKind: 'indirect',
      isChangedToChanged: true,
      dependencyPath: chain.dependencyPath,
      evidence: chain.evidence,
    })
  }

  for (const impacted of result.impactedFiles) {
    for (const chain of getImpactedFileChains(impacted)) {
      if (chain.hopCount < 2) continue
      items.push({
        id: `indirect-${chain.changedFile}->${impacted.filename}-${chain.hopCount}`,
        targetFilename: impacted.filename,
        changedFile: chain.changedFile,
        hopCount: chain.hopCount,
        relationshipKind: 'indirect',
        isChangedToChanged: false,
        dependencyPath: chain.dependencyPath,
        evidence: chain.evidence,
      })
    }
  }

  return items.sort((a, b) => {
    if (a.hopCount !== b.hopCount) return a.hopCount - b.hopCount
    return a.targetFilename.localeCompare(b.targetFilename)
  })
}

export function formatImportedSymbols(rel: DependencyRelationship): string {
  const parts: string[] = []
  if (rel.defaultImport) {
    parts.push(rel.defaultImport)
  }
  if (rel.namedImports.length > 0) {
    parts.push(rel.namedImports.join(', '))
  }
  if (rel.namespaceImport) {
    parts.push(`* as ${rel.namespaceImport}`)
  }
  return parts.length > 0 ? parts.join(', ') : 'module side effects'
}

export function collectImportedSymbolNames(
  relationships: readonly DependencyRelationship[],
): string[] {
  const names: string[] = []
  const seen = new Set<string>()

  const addName = (label: string) => {
    if (seen.has(label)) return
    seen.add(label)
    names.push(label)
  }

  for (const rel of relationships) {
    if (rel.matchedExports.length > 0) {
      for (const sym of rel.matchedExports) {
        addName(
          sym === 'default' && rel.defaultImport ? rel.defaultImport : sym,
        )
      }
      continue
    }

    if (rel.defaultImport) {
      addName(rel.defaultImport)
    }
    for (const named of rel.namedImports) {
      addName(named)
    }
    if (rel.namespaceImport) {
      addName(`* as ${rel.namespaceImport}`)
    }
  }

  return names
}

/**
 * Generates a concise plain-English summary strictly from verified static analysis
 * results without repeating counts already shown in Quick Overview.
 */
export function buildImpactReportSummary(result: ImpactAnalysisResult): {
  headline: string
  detail: string
} {
  const {
    totalChangedFiles,
    analyzedChangedTsFiles,
    totalImpactedFilesCount = result.impactedFiles.length,
    directRelationshipsCount = getDirectRelationships(result).length,
    indirectRelationshipsCount = getIndirectRelationships(result).length,
    maxDependencyDepth = 1,
  } = result.analysisSummary

  if (totalChangedFiles === 0) {
    return {
      headline: 'No changed files were detected in this pull request.',
      detail: 'Select a pull request with code changes to inspect impact.',
    }
  }

  if (analyzedChangedTsFiles === 0) {
    return {
      headline: 'No TypeScript or TSX files changed in this pull request.',
      detail:
        'Static import tracing and TypeScript risk inspection apply to .ts and .tsx modules.',
    }
  }

  if (totalImpactedFilesCount === 0 && directRelationshipsCount === 0) {
    return {
      headline:
        'Changes appear isolated — no downstream TypeScript dependents were detected.',
      detail:
        'Expand Technical Evidence to review scanned files, exports, or any unresolved imports.',
    }
  }

  const affectedPreview = result.impactedFiles
    .slice(0, 2)
    .map((file) => getShortFileName(file.filename))
    .join(', ')
  const remainingCount = Math.max(0, result.impactedFiles.length - 2)
  const previewSuffix =
    remainingCount > 0 ? `, +${remainingCount} more` : ''

  return {
    headline:
      totalImpactedFilesCount > 0
        ? `Changes connect to ${totalImpactedFilesCount} additional ${totalImpactedFilesCount === 1 ? 'file' : 'files'}${affectedPreview ? ` (${affectedPreview}${previewSuffix})` : ''}.`
        : 'Dependency connections exist between the changed files themselves.',
    detail: `Static analysis traced ${directRelationshipsCount} direct and ${indirectRelationshipsCount} indirect ${directRelationshipsCount + indirectRelationshipsCount === 1 ? 'link' : 'links'} up to ${maxDependencyDepth} ${maxDependencyDepth === 1 ? 'hop' : 'hops'}.`,
  }
}

/**
 * Builds a deterministic tree from all verified dependency chains
 * (including changed-to-changed links and additional impacted files).
 */
export function buildDependencyTree(
  result: ImpactAnalysisResult,
): DependencyTreeNode[] {
  const changedSet = new Set(result.changedFiles.map((file) => file.filename))
  const allChains: DependencyChain[] = [
    ...(result.changedFileDependencies ?? []),
    ...result.impactedFiles.flatMap(getImpactedFileChains),
  ]

  // Index verified edge evidence by `${sourceFile}->${targetFile}` so each
  // tree edge exposes complete import details without repeating paths elsewhere.
  const edgesByPair = new Map<string, DependencyRelationship[]>()
  const addEdgeToIndex = (rel: DependencyRelationship) => {
    const key = `${rel.sourceFile}->${rel.targetFile}`
    const list = edgesByPair.get(key) ?? []
    const alreadyExists = list.some(
      (existing) =>
        existing.line === rel.line && existing.importPath === rel.importPath,
    )
    if (!alreadyExists) {
      list.push(rel)
      edgesByPair.set(key, list)
    }
  }

  for (const rel of result.dependencyRelationships) {
    addEdgeToIndex(rel)
  }
  for (const chain of allChains) {
    for (const rel of chain.evidence) {
      addEdgeToIndex(rel)
    }
  }

  if (allChains.length === 0 && result.dependencyRelationships.length === 0) {
    return []
  }

  const rootMap = new Map<string, DependencyTreeNode>()

  const getOrCreateRoot = (filename: string): DependencyTreeNode => {
    let root = rootMap.get(filename)
    if (!root) {
      root = {
        filename,
        role: 'changed',
        depth: 0,
        isChangedFile: true,
        edgeEvidence: [],
        children: [],
      }
      rootMap.set(filename, root)
    }
    return root
  }

  const appendEdgeEvidence = (
    node: DependencyTreeNode,
    parentFile: string,
    childFile: string,
    chainEvidence: readonly DependencyRelationship[],
  ) => {
    const candidates = [
      ...chainEvidence.filter(
        (rel) => rel.sourceFile === childFile && rel.targetFile === parentFile,
      ),
      ...(edgesByPair.get(`${childFile}->${parentFile}`) ?? []),
    ]

    for (const rel of candidates) {
      const exists = node.edgeEvidence.some(
        (existing) =>
          existing.sourceFile === rel.sourceFile &&
          existing.targetFile === rel.targetFile &&
          existing.line === rel.line &&
          existing.importPath === rel.importPath,
      )
      if (!exists) {
        node.edgeEvidence.push(rel)
      }
    }
  }

  for (const chain of allChains) {
    if (chain.dependencyPath.length < 2) continue

    let currentNode = getOrCreateRoot(chain.dependencyPath[0])

    for (let depth = 1; depth < chain.dependencyPath.length; depth++) {
      const parentFile = chain.dependencyPath[depth - 1]
      const segFile = chain.dependencyPath[depth]
      let child = currentNode.children.find((node) => node.filename === segFile)
      if (!child) {
        child = {
          filename: segFile,
          role: depth === 1 ? 'direct' : 'indirect',
          depth,
          isChangedFile: changedSet.has(segFile),
          edgeEvidence: [],
          children: [],
        }
        currentNode.children.push(child)
      }
      appendEdgeEvidence(child, parentFile, segFile, chain.evidence)
      currentNode = child
    }
  }

  if (rootMap.size === 0 && result.dependencyRelationships.length > 0) {
    for (const rel of result.dependencyRelationships) {
      const root = getOrCreateRoot(rel.targetFile)
      let child = root.children.find((node) => node.filename === rel.sourceFile)
      if (!child) {
        child = {
          filename: rel.sourceFile,
          role: 'direct',
          depth: 1,
          isChangedFile: changedSet.has(rel.sourceFile),
          edgeEvidence: [],
          children: [],
        }
        root.children.push(child)
      }
      appendEdgeEvidence(child, rel.targetFile, rel.sourceFile, [rel])
    }
  }

  return Array.from(rootMap.values()).sort((a, b) =>
    a.filename.localeCompare(b.filename),
  )
}

/**
 * Generates a plain-English summary for an additional impacted file,
 * describing all of its verified direct/indirect chains without reducing
 * multi-distance files to a single global hop count.
 */
export function describeImpactedFilePlainEnglish(
  impacted: ImpactedFile,
  changedFilesMap: ReadonlyMap<string, AnalyzedChangedFile>,
): string {
  const fileName = getShortFileName(impacted.filename)
  const chains = getImpactedFileChains(impacted)

  if (chains.length === 1) {
    const chain = chains[0]
    if (chain.hopCount === 1) {
      const edge = chain.evidence[0]
      if (!edge) {
        return `${fileName} directly imports ${getShortFileName(chain.changedFile)}.`
      }
      const targetName = getShortFileName(edge.targetFile)
      const symbols = formatImportedSymbols(edge)
      if (changedFilesMap.get(edge.targetFile)?.status === 'removed') {
        return `${fileName} directly imports ${symbols} from ${targetName}, which was removed in this PR.`
      }
      if (edge.relationshipType === 're_export') {
        return `${fileName} directly re-exports ${symbols} from ${targetName}.`
      }
      if (edge.isTypeOnly) {
        return `${fileName} directly imports TypeScript types (${symbols}) from ${targetName}.`
      }
      return `${fileName} directly imports ${symbols} from ${targetName}.`
    }

    const parent =
      chain.dependencyPath.length >= 2
        ? getShortFileName(chain.dependencyPath[chain.dependencyPath.length - 2])
        : 'an upstream file'
    return `${fileName} imports ${parent}, creating a ${chain.hopCount}-hop indirect connection to ${getShortFileName(chain.changedFile)}.`
  }

  const chainDescriptions = chains.map(
    (chain) =>
      `${chain.hopCount} ${chain.hopCount === 1 ? 'hop' : 'hops'} from ${getShortFileName(chain.changedFile)}`,
  )
  return `${fileName} is reachable from ${chains.length} changed files (${chainDescriptions.join('; ')}).`
}

/**
 * Builds concise, deduplicated Before You Merge checks driven by actionable
 * behavioral risks, broken removed-file references, skipped non-TS changes, or
 * significant scan coverage limits — never merely because two files import each other.
 */
export function buildBeforeYouMergeChecks(
  result: ImpactAnalysisResult,
): MergeVerificationCheck[] {
  const checks: MergeVerificationCheck[] = []
  const seenKeys = new Set<string>()

  const addCheck = (check: MergeVerificationCheck) => {
    const dedupKey = `${check.title.trim().toLowerCase()}|${(check.sourceFile ?? '').toLowerCase()}`
    if (seenKeys.has(dedupKey)) return
    seenKeys.add(dedupKey)
    checks.push(check)
  }

  const changedFilesMap = new Map(
    result.changedFiles.map((file) => [file.filename, file]),
  )

  // 1. Concrete broken imports to files removed in this PR
  for (const item of getDirectRelationships(result)) {
    const rel = item.evidence[0]
    const targetStatus = changedFilesMap.get(item.changedFile)?.status
    if (targetStatus === 'removed' && rel) {
      addCheck({
        id: `removed-${item.id}`,
        title: `Update removed-module import in ${getShortFileName(item.targetFilename)}`,
        detail: `${item.targetFilename} (L${rel.line}) imports ${item.changedFile}, which was removed in this PR.`,
        sourceFile: item.targetFilename,
        line: rel.line,
      })
    }
  }

  // 2. Actionable checks derived from High/Medium evidence-backed AI risks
  const ai = result.aiAnalysis
  if (ai?.status === 'completed' && ai.risks.length > 0) {
    const prioritizedRisks = [...ai.risks].sort((a, b) => {
      const rank = { High: 0, Medium: 1, Low: 2 }
      return rank[a.riskLevel] - rank[b.riskLevel]
    })

    for (const risk of prioritizedRisks) {
      if (risk.riskLevel === 'Low' && checks.length >= 2) continue

      const linkedTest = ai.regressionTests.find(
        (testItem) =>
          testItem.relatedRiskTitle?.trim().toLowerCase() ===
          risk.title.trim().toLowerCase(),
      )
      const primaryFile = risk.affectedFiles[0]
      const primaryLine = risk.evidence[0]?.line

      addCheck({
        id: `risk-check-${risk.id}`,
        title: linkedTest ? linkedTest.title : `Verify: ${risk.title}`,
        detail: linkedTest
          ? `${linkedTest.behaviorToTest} Expected: ${linkedTest.expectedResult}`
          : risk.description,
        sourceFile: primaryFile,
        line: primaryLine,
      })
    }
  }

  // 3. Non-TypeScript changes that AST & TS risk analysis do not cover
  const nonTsChanged = result.changedFiles.filter((file) => !file.analyzed)
  if (nonTsChanged.length > 0) {
    addCheck({
      id: 'non-ts-files',
      title: `Verify ${nonTsChanged.length} non-TypeScript ${nonTsChanged.length === 1 ? 'change' : 'changes'} manually`,
      detail: `Outside TS analysis scope: ${nonTsChanged.map((f) => getShortFileName(f.filename)).join(', ')}.`,
    })
  }

  // 4. Material coverage limitations (tree truncation, depth cap, missing head source)
  const coverageWarnings = result.warnings.filter((warning) =>
    /(truncated|first \d+ files|maximum traversal depth|not retrieved at the pr head commit)/i.test(
      warning,
    ),
  )
  if (coverageWarnings.length > 0) {
    addCheck({
      id: 'coverage-warning-check',
      title: 'Confirm scan coverage limits did not omit affected callers',
      detail: coverageWarnings[0],
    })
  }

  return checks
}

/**
 * Provides a calm, accurate explanation when zero direct or indirect dependencies are found.
 */
export function buildEmptyDependencyReason(
  result: ImpactAnalysisResult,
): { headline: string; detail: string } {
  const { analyzedChangedTsFiles, analyzedRepositoryTsFiles } =
    result.analysisSummary

  if (analyzedChangedTsFiles === 0) {
    return {
      headline: 'No TypeScript dependency connections to display.',
      detail:
        'This pull request did not modify any .ts or .tsx files. Static analysis currently inspects TypeScript and TSX imports only.',
    }
  }

  const exposedCount = result.changedFiles
    .filter((file) => file.analyzed)
    .reduce((total, file) => total + file.exports.length, 0)

  if (exposedCount === 0) {
    return {
      headline: 'No dependent files found.',
      detail:
        'The modified TypeScript/TSX files do not export symbols imported by other modules.',
    }
  }

  return {
    headline: 'No dependent files found.',
    detail: `Scanned ${analyzedRepositoryTsFiles} TypeScript/TSX files at commit ${result.headSha.slice(0, 7)} and found no direct or indirect relative imports referencing the changed modules.`,
  }
}
