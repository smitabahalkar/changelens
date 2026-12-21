import path from 'node:path'
import ts from 'typescript'

export const DEFAULT_MAX_TRAVERSAL_DEPTH = 5

export interface ExportedSymbolInfo {
  name: string
  kind: 'default' | 'named'
}

export interface ImportReference {
  importPath: string
  resolvedPath: string | null
  importStatement: string
  defaultImport: string | null
  namedImports: string[]
  namespaceImport: string | null
  isTypeOnly: boolean
  line: number
}

export interface AnalyzedChangedFile {
  filename: string
  status: string
  analyzed: boolean
  reason?: string
  exports: ExportedSymbolInfo[]
  imports: ImportReference[]
}

export interface DependencyRelationship {
  sourceFile: string
  targetFile: string
  relationshipType: 'direct_import' | 're_export' | 'dynamic_import'
  importPath: string
  importStatement: string
  defaultImport: string | null
  namedImports: string[]
  namespaceImport: string | null
  matchedExports: string[]
  isTypeOnly: boolean
  line: number
  depth: number
  verified: true
}

export interface DependencyChain {
  changedFile: string
  hopCount: number
  relationshipKind: 'direct' | 'indirect'
  dependencyPath: string[]
  evidence: DependencyRelationship[]
}

export interface ImpactedFile {
  filename: string
  dependencyType: 'direct' | 'indirect'
  depth: number
  minDepth: number
  maxDepth: number
  verificationStatus: 'direct_verified' | 'indirect_verified'
  dependsOn: string[]
  dependencyPath: string[]
  chains: DependencyChain[]
  relationshipCount: number
  evidence: DependencyRelationship[]
}

export interface ImpactAnalysisSummary {
  totalChangedFiles: number
  analyzedChangedTsFiles: number
  directlyDependentFilesCount: number
  indirectlyDependentFilesCount: number
  totalImpactedFilesCount: number
  directRelationshipsCount: number
  indirectRelationshipsCount: number
  maxDependencyDepth: number
  traversalDepthLimit: number
  totalDependencyRelationships: number
  analyzedRepositoryTsFiles: number
}

export interface ImpactAnalysisResult {
  repository: string
  pullNumber: number
  headSha: string
  changedFiles: AnalyzedChangedFile[]
  impactedFiles: ImpactedFile[]
  directDependents: ImpactedFile[]
  indirectDependents: ImpactedFile[]
  changedFileDependencies: DependencyChain[]
  dependencyRelationships: DependencyRelationship[]
  analysisSummary: ImpactAnalysisSummary
  warnings: string[]
}

export interface ChangedFileInput {
  filename: string
  status: string
}

export interface RepositorySourceFileInput {
  path: string
  content: string
}

export interface StaticImpactInput {
  repository: string
  pullNumber: number
  headSha: string
  changedFiles: readonly ChangedFileInput[]
  allRepositoryFilePaths: readonly string[]
  sourceFiles: readonly RepositorySourceFileInput[]
  initialWarnings?: readonly string[]
  maxDepth?: number
}

const TS_EXTENSIONS = ['.ts', '.tsx']
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx']
const SOURCE_SPECIFIER_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx']

export function normalizeRepoPath(filePath: string): string {
  const posix = filePath.replace(/\\/g, '/').trim()
  const normalized = path.posix.normalize(posix)
  return normalized.replace(/^\.\//, '').replace(/^\/+/, '')
}

export function isTypeScriptSourceFile(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  if (lower.endsWith('.d.ts') || lower.endsWith('.d.tsx')) {
    return false
  }
  return TS_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

function getScriptKind(filePath: string): ts.ScriptKind {
  return filePath.toLowerCase().endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS
}

/**
 * Resolves a relative import/export specifier from `importerPath` against the
 * known repository file paths, supporting explicit extensions (.ts, .tsx, .js, .jsx),
 * extensionless imports, TypeScript ESM (.js/.jsx -> .ts/.tsx), and index files.
 */
export function resolveRelativeModulePath(
  importerPath: string,
  specifier: string,
  knownFilePaths: ReadonlySet<string>,
): string | null {
  const cleanSpecifier = specifier.trim()
  const isRelative =
    cleanSpecifier === '.' ||
    cleanSpecifier === '..' ||
    cleanSpecifier.startsWith('./') ||
    cleanSpecifier.startsWith('../')

  if (!isRelative) {
    return null
  }

  const normalizedImporter = normalizeRepoPath(importerPath)
  const importerDir = path.posix.dirname(normalizedImporter)
  const normalizedBase = path.posix.normalize(
    path.posix.join(importerDir, cleanSpecifier),
  )

  if (normalizedBase.startsWith('..')) {
    return null
  }

  const candidates: string[] = [normalizedBase]

  for (const ext of RESOLVE_EXTENSIONS) {
    candidates.push(`${normalizedBase}${ext}`)
  }

  // Handle TypeScript ESM-style imports where `.js` / `.jsx` refers to `.ts` / `.tsx`
  if (normalizedBase.endsWith('.js') || normalizedBase.endsWith('.jsx')) {
    const withoutExt = normalizedBase.replace(/\.(js|jsx)$/, '')
    for (const ext of TS_EXTENSIONS) {
      candidates.push(`${withoutExt}${ext}`)
    }
  }

  for (const ext of RESOLVE_EXTENSIONS) {
    candidates.push(path.posix.join(normalizedBase, `index${ext}`))
  }

  for (const candidate of candidates) {
    if (knownFilePaths.has(candidate)) {
      return candidate
    }
  }

  return null
}

function isLikelySourceModuleSpecifier(specifier: string): boolean {
  const clean = specifier.trim()
  if (
    clean !== '.' &&
    clean !== '..' &&
    !clean.startsWith('./') &&
    !clean.startsWith('../')
  ) {
    return false
  }
  const baseName = path.posix.basename(clean)
  if (!baseName.includes('.')) {
    return true
  }
  const lower = baseName.toLowerCase()
  return SOURCE_SPECIFIER_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

function extractExports(sourceFile: ts.SourceFile): ExportedSymbolInfo[] {
  const exportsList: ExportedSymbolInfo[] = []
  const seen = new Set<string>()

  const addExport = (name: string, kind: 'default' | 'named') => {
    const key = `${kind}:${name}`
    if (seen.has(key)) return
    seen.add(key)
    exportsList.push({ name, kind })
  }

  const hasExportModifier = (node: ts.Node): boolean => {
    const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined
    return Boolean(
      modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword),
    )
  }

  const hasDefaultModifier = (node: ts.Node): boolean => {
    const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined
    return Boolean(
      modifiers?.some((mod) => mod.kind === ts.SyntaxKind.DefaultKeyword),
    )
  }

  for (const statement of sourceFile.statements) {
    if (ts.isExportAssignment(statement)) {
      addExport('default', 'default')
      continue
    }

    if (ts.isExportDeclaration(statement)) {
      if (
        statement.exportClause &&
        ts.isNamedExports(statement.exportClause)
      ) {
        for (const spec of statement.exportClause.elements) {
          addExport(
            spec.name.text,
            spec.name.text === 'default' ? 'default' : 'named',
          )
        }
      }
      continue
    }

    if (!hasExportModifier(statement)) {
      continue
    }

    if (hasDefaultModifier(statement)) {
      addExport('default', 'default')
      continue
    }

    if (
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement)
    ) {
      if (statement.name) {
        addExport(statement.name.text, 'named')
      }
      continue
    }

    if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          addExport(decl.name.text, 'named')
        }
      }
    }
  }

  return exportsList
}

interface RawModuleReference {
  relationshipType: 'direct_import' | 're_export' | 'dynamic_import'
  specifier: string
  importStatement: string
  defaultImport: string | null
  namedImports: string[]
  namespaceImport: string | null
  isTypeOnly: boolean
  line: number
}

function formatAstStatement(node: ts.Node, sourceFile: ts.SourceFile): string {
  return node.getText(sourceFile).replace(/\s+/g, ' ').trim()
}

function extractModuleReferences(
  sourceFile: ts.SourceFile,
): RawModuleReference[] {
  const references: RawModuleReference[] = []

  for (const statement of sourceFile.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const clause = statement.importClause
      const defaultImport = clause?.name ? clause.name.text : null
      const namedImports: string[] = []
      let namespaceImport: string | null = null

      if (clause?.namedBindings) {
        if (ts.isNamedImports(clause.namedBindings)) {
          for (const spec of clause.namedBindings.elements) {
            namedImports.push(
              spec.propertyName
                ? `${spec.propertyName.text} as ${spec.name.text}`
                : spec.name.text,
            )
          }
        } else if (ts.isNamespaceImport(clause.namedBindings)) {
          namespaceImport = clause.namedBindings.name.text
        }
      }

      const line =
        sourceFile.getLineAndCharacterOfPosition(
          statement.getStart(sourceFile),
        ).line + 1

      references.push({
        relationshipType: 'direct_import',
        specifier: statement.moduleSpecifier.text,
        importStatement: formatAstStatement(statement, sourceFile),
        defaultImport,
        namedImports,
        namespaceImport,
        isTypeOnly: Boolean(clause?.isTypeOnly),
        line,
      })
      continue
    }

    if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      const namedImports: string[] = []
      let namespaceImport: string | null = null

      if (statement.exportClause) {
        if (ts.isNamedExports(statement.exportClause)) {
          for (const spec of statement.exportClause.elements) {
            namedImports.push(
              spec.propertyName
                ? `${spec.propertyName.text} as ${spec.name.text}`
                : spec.name.text,
            )
          }
        } else if (ts.isNamespaceExport(statement.exportClause)) {
          namespaceImport = statement.exportClause.name.text
        }
      } else {
        namespaceImport = '*'
      }

      const line =
        sourceFile.getLineAndCharacterOfPosition(
          statement.getStart(sourceFile),
        ).line + 1

      references.push({
        relationshipType: 're_export',
        specifier: statement.moduleSpecifier.text,
        importStatement: formatAstStatement(statement, sourceFile),
        defaultImport: null,
        namedImports,
        namespaceImport,
        isTypeOnly: Boolean(statement.isTypeOnly),
        line,
      })
    }
  }

  const visitDynamicImports = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const line =
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
          .line + 1

      references.push({
        relationshipType: 'dynamic_import',
        specifier: node.arguments[0].text,
        importStatement: formatAstStatement(node, sourceFile),
        defaultImport: null,
        namedImports: [],
        namespaceImport: null,
        isTypeOnly: false,
        line,
      })
    }

    ts.forEachChild(node, visitDynamicImports)
  }

  ts.forEachChild(sourceFile, visitDynamicImports)

  return references
}

function matchImportedSymbols(
  ref: RawModuleReference,
  targetExports: readonly ExportedSymbolInfo[],
): string[] {
  const exportedNamed = new Set(
    targetExports.filter((exp) => exp.kind === 'named').map((exp) => exp.name),
  )
  const hasDefaultExport = targetExports.some((exp) => exp.kind === 'default')

  const matched: string[] = []
  if (ref.defaultImport && hasDefaultExport) {
    matched.push('default')
  }

  for (const named of ref.namedImports) {
    const originalName = named.split(' as ')[0]?.trim() ?? named
    if (exportedNamed.has(originalName)) {
      matched.push(originalName)
    }
  }

  if (ref.namespaceImport) {
    for (const exp of targetExports) {
      if (exp.kind === 'named') {
        matched.push(exp.name)
      }
    }
  }

  return matched
}

interface TraversalQueueNode {
  file: string
  depth: number
  dependencyPath: string[]
  chainEvidence: DependencyRelationship[]
}

/**
 * Runs multi-level static TypeScript AST dependency analysis across repository
 * source files at the PR head commit. Traces reverse dependencies relative to
 * each changed file while keeping changed files separate from additional
 * impacted files.
 */
export function analyzeStaticImpact(
  input: StaticImpactInput,
): ImpactAnalysisResult {
  const warnings = [...(input.initialWarnings ?? [])]
  const maxDepth =
    typeof input.maxDepth === 'number' &&
    Number.isInteger(input.maxDepth) &&
    input.maxDepth > 0
      ? input.maxDepth
      : DEFAULT_MAX_TRAVERSAL_DEPTH

  const sourceMap = new Map<string, string>()
  for (const file of input.sourceFiles) {
    sourceMap.set(normalizeRepoPath(file.path), file.content)
  }

  const normalizedChangedFiles = input.changedFiles.map((changed) => ({
    filename: normalizeRepoPath(changed.filename),
    status: changed.status,
  }))

  const knownFilePaths = new Set<string>(
    input.allRepositoryFilePaths.map((filePath) => normalizeRepoPath(filePath)),
  )
  for (const changed of normalizedChangedFiles) {
    if (changed.status !== 'removed') {
      knownFilePaths.add(changed.filename)
    }
  }
  const resolvableFilePaths = new Set<string>(knownFilePaths)
  for (const changed of normalizedChangedFiles) {
    resolvableFilePaths.add(changed.filename)
  }

  const parsedSourceFiles = new Map<string, ts.SourceFile>()
  const exportsByFile = new Map<string, ExportedSymbolInfo[]>()

  for (const [filePath, content] of sourceMap.entries()) {
    if (!isTypeScriptSourceFile(filePath)) continue
    const sf = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      getScriptKind(filePath),
    )
    parsedSourceFiles.set(filePath, sf)
    exportsByFile.set(filePath, extractExports(sf))
  }

  const changedFileByName = new Map<string, AnalyzedChangedFile>()
  const changedTsFileSet = new Set<string>()

  for (const changed of normalizedChangedFiles) {
    if (!isTypeScriptSourceFile(changed.filename)) {
      changedFileByName.set(changed.filename, {
        filename: changed.filename,
        status: changed.status,
        analyzed: false,
        reason: 'Skipped non-TypeScript file from TypeScript AST analysis.',
        exports: [],
        imports: [],
      })
      continue
    }

    changedTsFileSet.add(changed.filename)

    const parsed = parsedSourceFiles.get(changed.filename)
    if (!parsed) {
      const reason =
        changed.status === 'removed'
          ? 'File was removed in this pull request; checking remaining files for stale imports.'
          : 'Source file content was not retrieved at the PR head commit.'
      warnings.push(`${changed.filename}: ${reason}`)

      exportsByFile.set(changed.filename, [])
      changedFileByName.set(changed.filename, {
        filename: changed.filename,
        status: changed.status,
        analyzed: changed.status === 'removed',
        reason,
        exports: [],
        imports: [],
      })
      continue
    }

    const exportsInfo = exportsByFile.get(changed.filename) ?? []
    const rawRefs = extractModuleReferences(parsed)
    const importsInfo: ImportReference[] = rawRefs.map((ref) => ({
      importPath: ref.specifier,
      resolvedPath: resolveRelativeModulePath(
        changed.filename,
        ref.specifier,
        resolvableFilePaths,
      ),
      importStatement: ref.importStatement,
      defaultImport: ref.defaultImport,
      namedImports: ref.namedImports,
      namespaceImport: ref.namespaceImport,
      isTypeOnly: ref.isTypeOnly,
      line: ref.line,
    }))

    changedFileByName.set(changed.filename, {
      filename: changed.filename,
      status: changed.status,
      analyzed: true,
      exports: exportsInfo,
      imports: importsInfo,
    })
  }

  if (changedTsFileSet.size === 0) {
    warnings.push(
      'No changed .ts or .tsx files were found in this pull request.',
    )
  }

  // Build reverse dependency graph: targetFile -> Set<importerFile>
  // and edge map: `${importerFile}->${targetFile}` -> verified edge evidence (deduped)
  const reverseAdjacency = new Map<string, Set<string>>()
  const edgeEvidenceMap = new Map<
    string,
    Omit<DependencyRelationship, 'depth'>[]
  >()
  const edgeDedupKeys = new Set<string>()
  const unresolvedSourceImports: string[] = []

  const sortedRepoFiles = Array.from(parsedSourceFiles.keys()).sort((a, b) =>
    a.localeCompare(b),
  )

  for (const repoFilePath of sortedRepoFiles) {
    const sourceFile = parsedSourceFiles.get(repoFilePath)
    if (!sourceFile) continue

    const refs = extractModuleReferences(sourceFile)

    for (const ref of refs) {
      const resolvedTarget = resolveRelativeModulePath(
        repoFilePath,
        ref.specifier,
        resolvableFilePaths,
      )

      if (!resolvedTarget) {
        if (isLikelySourceModuleSpecifier(ref.specifier)) {
          unresolvedSourceImports.push(
            `${repoFilePath} (L${ref.line}): "${ref.specifier}"`,
          )
        }
        continue
      }

      if (resolvedTarget === repoFilePath) {
        continue
      }

      const targetExports = exportsByFile.get(resolvedTarget) ?? []
      const matchedExports = matchImportedSymbols(ref, targetExports)

      let importers = reverseAdjacency.get(resolvedTarget)
      if (!importers) {
        importers = new Set<string>()
        reverseAdjacency.set(resolvedTarget, importers)
      }
      importers.add(repoFilePath)

      const pairKey = `${repoFilePath}->${resolvedTarget}`
      const dedupKey = `${pairKey}:${ref.line}:${ref.specifier}:${ref.relationshipType}`
      if (edgeDedupKeys.has(dedupKey)) {
        continue
      }
      edgeDedupKeys.add(dedupKey)

      let list = edgeEvidenceMap.get(pairKey)
      if (!list) {
        list = []
        edgeEvidenceMap.set(pairKey, list)
      }

      list.push({
        sourceFile: repoFilePath,
        targetFile: resolvedTarget,
        relationshipType: ref.relationshipType,
        importPath: ref.specifier,
        importStatement: ref.importStatement,
        defaultImport: ref.defaultImport,
        namedImports: ref.namedImports,
        namespaceImport: ref.namespaceImport,
        matchedExports,
        isTypeOnly: ref.isTypeOnly,
        line: ref.line,
        verified: true,
      })
    }
  }

  if (unresolvedSourceImports.length > 0) {
    const preview = unresolvedSourceImports.slice(0, 3).join('; ')
    const suffix =
      unresolvedSourceImports.length > 3
        ? ` (+${unresolvedSourceImports.length - 3} more)`
        : ''
    warnings.push(
      `Skipped ${unresolvedSourceImports.length} unresolved relative import(s): ${preview}${suffix}.`,
    )
  }

  // Run independent BFS per changed .ts/.tsx file so hop counts and complete
  // paths are preserved relative to each changed file that starts a chain.
  const impactedFilesMap = new Map<
    string,
    {
      chains: DependencyChain[]
      changedTargets: Set<string>
      allEvidence: DependencyRelationship[]
    }
  >()
  const changedFileDependencies: DependencyChain[] = []
  const traversedRelationshipsMap = new Map<string, DependencyRelationship>()
  let maxDepthTruncated = false

  const recordTraversedEdge = (
    edge: Omit<DependencyRelationship, 'depth'>,
    depth: number,
  ): DependencyRelationship => {
    const withDepth: DependencyRelationship = { ...edge, depth }
    const relKey = `${edge.sourceFile}->${edge.targetFile}:${edge.line}:${edge.importPath}`
    const existing = traversedRelationshipsMap.get(relKey)
    if (!existing || depth < existing.depth) {
      traversedRelationshipsMap.set(relKey, withDepth)
    }
    return withDepth
  }

  const sortedChangedTsFiles = Array.from(changedTsFileSet).sort((a, b) =>
    a.localeCompare(b),
  )

  for (const rootChangedFile of sortedChangedTsFiles) {
    const visitedInRoot = new Set<string>([rootChangedFile])
    const queue: TraversalQueueNode[] = [
      {
        file: rootChangedFile,
        depth: 0,
        dependencyPath: [rootChangedFile],
        chainEvidence: [],
      },
    ]

    let headIndex = 0
    while (headIndex < queue.length) {
      const current = queue[headIndex++]
      const importers = reverseAdjacency.get(current.file)
      if (!importers || importers.size === 0) {
        continue
      }

      const sortedImporters = Array.from(importers).sort((a, b) =>
        a.localeCompare(b),
      )

      for (const importerFile of sortedImporters) {
        const nextDepth = current.depth + 1

        if (nextDepth > maxDepth) {
          if (!visitedInRoot.has(importerFile)) {
            maxDepthTruncated = true
          }
          continue
        }

        if (visitedInRoot.has(importerFile)) {
          continue
        }
        visitedInRoot.add(importerFile)

        const pairKey = `${importerFile}->${current.file}`
        const pairEdges = edgeEvidenceMap.get(pairKey) ?? []
        const stepEdges = pairEdges.map((edge) =>
          recordTraversedEdge(edge, nextDepth),
        )
        const nextPath = [...current.dependencyPath, importerFile]
        const nextChainEvidence = [...current.chainEvidence, ...stepEdges]

        const chain: DependencyChain = {
          changedFile: rootChangedFile,
          hopCount: nextDepth,
          relationshipKind: nextDepth === 1 ? 'direct' : 'indirect',
          dependencyPath: nextPath,
          evidence: nextChainEvidence,
        }

        if (changedTsFileSet.has(importerFile)) {
          // Changed file depends on another changed file: preserve verified chain
          // and continue tracing downstream, without counting it as an additional
          // impacted file.
          changedFileDependencies.push(chain)
        } else {
          let entry = impactedFilesMap.get(importerFile)
          if (!entry) {
            entry = {
              chains: [],
              changedTargets: new Set<string>(),
              allEvidence: [],
            }
            impactedFilesMap.set(importerFile, entry)
          }
          entry.chains.push(chain)
          entry.changedTargets.add(rootChangedFile)
          entry.allEvidence.push(...nextChainEvidence)
        }

        queue.push({
          file: importerFile,
          depth: nextDepth,
          dependencyPath: nextPath,
          chainEvidence: nextChainEvidence,
        })
      }
    }
  }

  if (maxDepthTruncated) {
    warnings.push(
      `Maximum traversal depth (${maxDepth} hops) reached; deeper indirect dependents beyond ${maxDepth} hops were not explored.`,
    )
  }

  const impactedFiles: ImpactedFile[] = Array.from(impactedFilesMap.entries())
    .map(([filename, data]) => {
      const sortedChains = [...data.chains].sort((a, b) => {
        if (a.hopCount !== b.hopCount) return a.hopCount - b.hopCount
        return a.changedFile.localeCompare(b.changedFile)
      })
      const minDepth = sortedChains[0].hopCount
      const maxChainDepth = sortedChains[sortedChains.length - 1].hopCount

      const uniqueEvidence: DependencyRelationship[] = []
      const seenEvidence = new Set<string>()
      for (const edge of data.allEvidence) {
        const key = `${edge.sourceFile}->${edge.targetFile}:${edge.line}:${edge.importPath}`
        if (seenEvidence.has(key)) continue
        seenEvidence.add(key)
        uniqueEvidence.push(edge)
      }

      return {
        filename,
        dependencyType: (minDepth === 1 ? 'direct' : 'indirect') as
          | 'direct'
          | 'indirect',
        depth: minDepth,
        minDepth,
        maxDepth: maxChainDepth,
        verificationStatus: (minDepth === 1
          ? 'direct_verified'
          : 'indirect_verified') as 'direct_verified' | 'indirect_verified',
        dependsOn: Array.from(data.changedTargets).sort(),
        dependencyPath: sortedChains[0].dependencyPath,
        chains: sortedChains,
        relationshipCount: uniqueEvidence.length,
        evidence: uniqueEvidence,
      }
    })
    .sort((a, b) => {
      if (a.minDepth !== b.minDepth) {
        return a.minDepth - b.minDepth
      }
      return a.filename.localeCompare(b.filename)
    })

  const directDependents = impactedFiles.filter(
    (item) => item.dependencyType === 'direct',
  )
  const indirectDependents = impactedFiles.filter(
    (item) => item.dependencyType === 'indirect',
  )

  const allChains = [
    ...changedFileDependencies,
    ...impactedFiles.flatMap((file) => file.chains),
  ]
  const directRelationshipsCount = allChains.filter(
    (chain) => chain.hopCount === 1,
  ).length
  const indirectRelationshipsCount = allChains.filter(
    (chain) => chain.hopCount >= 2,
  ).length

  const maxDependencyDepth = allChains.reduce(
    (max, chain) => Math.max(max, chain.hopCount),
    0,
  )

  const dependencyRelationships = Array.from(
    traversedRelationshipsMap.values(),
  )
  const changedFiles = Array.from(changedFileByName.values())

  return {
    repository: input.repository,
    pullNumber: input.pullNumber,
    headSha: input.headSha,
    changedFiles,
    impactedFiles,
    directDependents,
    indirectDependents,
    changedFileDependencies,
    dependencyRelationships,
    analysisSummary: {
      totalChangedFiles: changedFiles.length,
      analyzedChangedTsFiles: changedFiles.filter((file) => file.analyzed).length,
      directlyDependentFilesCount: directDependents.length,
      indirectlyDependentFilesCount: indirectDependents.length,
      totalImpactedFilesCount: impactedFiles.length,
      directRelationshipsCount,
      indirectRelationshipsCount,
      maxDependencyDepth,
      traversalDepthLimit: maxDepth,
      totalDependencyRelationships: dependencyRelationships.length,
      analyzedRepositoryTsFiles: parsedSourceFiles.size,
    },
    warnings,
  }
}

/**
 * Temporary diagnostic logger for isolating source-retrieval, AST parsing,
 * path resolution, and reverse-dependency matching issues (logs no secrets).
 */
export function logImpactDiagnostics(
  input: StaticImpactInput,
  result: ImpactAnalysisResult,
): void {
  const scannedPaths = input.sourceFiles
    .map((file) => normalizeRepoPath(file.path))
    .filter((filePath) => isTypeScriptSourceFile(filePath))

  const resolvablePaths = new Set<string>(
    input.allRepositoryFilePaths.map((p) => normalizeRepoPath(p)),
  )
  for (const changed of input.changedFiles) {
    resolvablePaths.add(normalizeRepoPath(changed.filename))
  }

  const normalizedChanged = input.changedFiles.map((file) => ({
    raw: file.filename,
    normalized: normalizeRepoPath(file.filename),
    status: file.status,
  }))
  const changedPullRequestFiles = normalizedChanged.filter((file) =>
    file.normalized.endsWith('PullRequestFiles.tsx'),
  )

  const newAnalysisEntry = input.sourceFiles.find((file) =>
    normalizeRepoPath(file.path).endsWith('NewAnalysis.tsx'),
  )
  const newAnalysisPath = newAnalysisEntry
    ? normalizeRepoPath(newAnalysisEntry.path)
    : null

  let parsedImports: Array<{
    line: number
    specifier: string
    resolvedPath: string | null
    importStatement: string
  }> = []

  if (newAnalysisEntry && newAnalysisPath) {
    const sf = ts.createSourceFile(
      newAnalysisPath,
      newAnalysisEntry.content,
      ts.ScriptTarget.Latest,
      true,
      getScriptKind(newAnalysisPath),
    )
    parsedImports = extractModuleReferences(sf).map((ref) => ({
      line: ref.line,
      specifier: ref.specifier,
      resolvedPath: resolveRelativeModulePath(
        newAnalysisPath,
        ref.specifier,
        resolvablePaths,
      ),
      importStatement: ref.importStatement,
    }))
  }

  const resolvedPullRequestFilesPath = newAnalysisPath
    ? resolveRelativeModulePath(
        newAnalysisPath,
        './PullRequestFiles.tsx',
        resolvablePaths,
      )
    : null

  const changedNormalizedSet = new Set(
    normalizedChanged.map((item) => item.normalized),
  )
  const exactPathMatch =
    resolvedPullRequestFilesPath !== null &&
    changedNormalizedSet.has(resolvedPullRequestFilesPath)

  console.info(
    `[ImpactDebug] ${input.repository} PR #${input.pullNumber} (${input.headSha.slice(0, 7)})`,
    JSON.stringify(
      {
        scannedTsFilesCount: scannedPaths.length,
        hasNewAnalysisTsx: Boolean(newAnalysisPath),
        newAnalysisPath,
        newAnalysisParsedImports: parsedImports,
        resolvedRelativePullRequestFilesPath: resolvedPullRequestFilesPath,
        normalizedChangedPullRequestFiles: changedPullRequestFiles,
        allNormalizedChangedFiles: normalizedChanged,
        resolvedMatchesChangedPath: exactPathMatch,
        detectedAdditionalImpactedFiles: result.impactedFiles.length,
        detectedDirectDependents: result.directDependents.length,
        detectedIndirectDependents: result.indirectDependents.length,
      },
      null,
      2,
    ),
  )
}
