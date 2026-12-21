import ts from 'typescript'
import {
  normalizeRepoPath,
  type ImpactAnalysisResult,
  type RepositorySourceFileInput,
} from './impactAnalysis.service.js'

export type RiskSeverity = 'High' | 'Medium' | 'Low'
export type ConfidenceLevel = 'High' | 'Medium' | 'Low'
export type AiProviderName = 'openai' | 'gemini'

export interface AiRiskEvidence {
  file: string
  line?: number
  snippet: string
}

export interface AiRiskItem {
  id: string
  title: string
  description: string
  rationale: string
  affectedFiles: string[]
  evidence: AiRiskEvidence[]
  riskLevel: RiskSeverity
  confidence: ConfidenceLevel
}

export interface AiRegressionTestRecommendation {
  id: string
  title: string
  targetFiles: string[]
  behaviorToTest: string
  expectedResult: string
  relatedRiskTitle?: string
  priority: RiskSeverity
}

export type AiValidationRejectionReason =
  | 'malformed_json'
  | 'invalid_structure'
  | 'generic_risk'
  | 'outdated_unmount_warning'
  | 'ungrounded_file'
  | 'missing_evidence_or_line'
  | 'ungrounded_snippet'
  | 'unresolved_import_claim'
  | 'ignored_existing_safeguard'
  | 'missing_matching_test'
  | 'generic_test'

export interface AiAnalysisResult {
  status: 'completed' | 'not_configured' | 'skipped' | 'error'
  provider?: AiProviderName
  model?: string
  summary: string
  insufficientEvidenceNote?: string
  risks: AiRiskItem[]
  regressionTests: AiRegressionTestRecommendation[]
  errorCode?: string
  errorMessage?: string
  validationRejectionReasons?: AiValidationRejectionReason[]
  generatedAt?: string
}

export interface PullRequestDiffFileInput {
  filename: string
  status: string
  additions: number
  deletions: number
  patch: string | null
}

export interface AiAnalysisContextInput {
  repository: string
  pullNumber: number
  pullTitle: string
  headSha: string
  diffFiles: readonly PullRequestDiffFileInput[]
  impactResult: ImpactAnalysisResult
  sourceFiles: readonly RepositorySourceFileInput[]
}

export interface AiFetchOptions {
  fetchImpl?: typeof fetch
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini'
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
const DEFAULT_GEMINI_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta'
const DEFAULT_TIMEOUT_MS = 30000

const MAX_PATCH_CHARS_PER_FILE = 17000
const MAX_DIFF_POOL_CHARS = 18000
const MAX_CHANGED_SOURCE_CHARS = 7000
const MAX_DEPENDENT_SOURCE_CHARS = 2500
const MAX_SUPPORTING_SOURCE_CHARS = 1100
const MAX_TOTAL_CONTEXT_CHARS = 38000

export const INSUFFICIENT_EVIDENCE_MESSAGE =
  'No significant behavioral risk identified from the available evidence.'

export const AI_INCOMPLETE_VALIDATION_MESSAGE =
  "AI analysis couldn't produce sufficiently supported findings. Static dependency analysis is available, but behavioral risk assessment is incomplete."

const VALID_LEVELS = new Set<RiskSeverity>(['High', 'Medium', 'Low'])

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n... [truncated for token budget]`
}

function parseDiffHunkTargetLines(patch: string | null): number[] {
  if (!patch) return []
  const focusLines: number[] = []
  const hunkRegex = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm
  let match: RegExpExecArray | null
  while ((match = hunkRegex.exec(patch)) !== null) {
    const start = Number(match[1])
    const count = match[2] ? Number(match[2]) : 1
    if (Number.isInteger(start) && start > 0) {
      focusLines.push(start)
      if (Number.isInteger(count) && count > 1) {
        focusLines.push(start + Math.floor(count / 2))
        focusLines.push(start + count - 1)
      }
    }
  }
  return focusLines
}

function extractStructuralAnchorLines(rawLines: readonly string[]): number[] {
  const anchors: number[] = []
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim()
    if (
      /^(export\s+(interface|type|function|class|const)\b|useEffect\s*\(|const\s+handle[A-Z]\w*|return\s*\(|return\s*\(\s*\)\s*=>)/.test(
        trimmed,
      ) ||
      /(\.abort\s*\(|signal\.aborted|\bcatch\s*\(|\.catch\s*\()/.test(trimmed)
    ) {
      anchors.push(i + 1)
    }
  }
  return anchors
}

function formatSourceWithFocusedLineNumbers(
  content: string,
  focusLines: readonly number[],
  maxChars: number,
  includeStructuralAnchors = false,
): string {
  const rawLines = content.split(/\r?\n/)
  const fullNumbered = rawLines
    .map((line, index) => `L${index + 1}: ${line}`)
    .join('\n')

  if (fullNumbered.length <= maxChars) {
    return fullNumbered
  }

  // Always reserve top imports/exports header, then distribute remaining budget
  // across distinct focus clusters (early, middle, and late regions) so an
  // early large hunk cannot starve handlers or JSX later in the file.
  const headerEnd = Math.min(rawLines.length, 24)
  const headerLines: string[] = []
  for (let lineNum = 1; lineNum <= headerEnd; lineNum++) {
    headerLines.push(`L${lineNum}: ${rawLines[lineNum - 1] ?? ''}`)
  }
  const headerChars = headerLines.join('\n').length

  const combinedAnchors = [
    ...focusLines,
    ...(includeStructuralAnchors ? extractStructuralAnchorLines(rawLines) : []),
  ]
    .filter(
      (line) =>
        Number.isInteger(line) && line > headerEnd && line <= rawLines.length,
    )
    .sort((a, b) => a - b)

  const clusters: Array<{ start: number; end: number }> = []
  for (const anchor of combinedAnchors) {
    const last = clusters[clusters.length - 1]
    if (!last || anchor - last.end >= 28) {
      clusters.push({ start: anchor, end: anchor })
    } else if (anchor - last.start <= 32) {
      // Keep closely related fetch + catch + cleanup anchors together in one span
      last.end = anchor
    } else {
      clusters.push({ start: anchor, end: anchor })
    }
  }

  const remainingForClusters = Math.max(
    400,
    maxChars - headerChars - clusters.length * 60,
  )
  const perClusterBudget =
    clusters.length > 0
      ? Math.max(250, Math.floor(remainingForClusters / clusters.length))
      : 0

  const ranges: Array<{ start: number; end: number }> = [
    { start: 1, end: headerEnd },
  ]

  for (const cluster of clusters) {
    let start = cluster.start
    let end = cluster.end
    let used = 0
    for (let lineNum = start; lineNum <= end; lineNum++) {
      used += (`L${lineNum}: ${rawLines[lineNum - 1] ?? ''}`).length + 1
    }

    // If the anchor span itself exceeds perClusterBudget, trim from the middle-end
    // while keeping the start and cleanup tail anchor when possible.
    while (used > perClusterBudget && end > start) {
      used -= (`L${end}: ${rawLines[end - 1] ?? ''}`).length + 1
      end--
    }

    while (used < perClusterBudget && (start > headerEnd + 1 || end < rawLines.length)) {
      let expanded = false
      if (end < rawLines.length) {
        const nextLineLen = (`L${end + 1}: ${rawLines[end] ?? ''}`).length + 1
        if (used + nextLineLen <= perClusterBudget) {
          end++
          used += nextLineLen
          expanded = true
        }
      }
      if (start > headerEnd + 1) {
        const prevLineLen =
          (`L${start - 1}: ${rawLines[start - 2] ?? ''}`).length + 1
        if (used + prevLineLen <= perClusterBudget) {
          start--
          used += prevLineLen
          expanded = true
        }
      }
      if (!expanded) break
    }

    ranges.push({ start, end })
  }

  ranges.sort((a, b) => a.start - b.start)
  const merged: Array<{ start: number; end: number }> = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (!last || range.start > last.end + 1) {
      merged.push({ ...range })
    } else {
      last.end = Math.max(last.end, range.end)
    }
  }

  const chunks: string[] = []
  let previousEnd = 0
  for (const range of merged) {
    if (range.start > previousEnd + 1) {
      chunks.push(
        `// ... [omitted unchanged lines L${previousEnd + 1}-L${range.start - 1}] ...`,
      )
    }
    for (let lineNum = range.start; lineNum <= range.end; lineNum++) {
      chunks.push(`L${lineNum}: ${rawLines[lineNum - 1] ?? ''}`)
    }
    previousEnd = range.end
  }

  if (previousEnd < rawLines.length) {
    chunks.push(
      `// ... [omitted lines L${previousEnd + 1}-L${rawLines.length}] ...`,
    )
  }

  const formatted = chunks.join('\n')
  if (formatted.length <= maxChars) {
    return formatted
  }

  // Drop trailing complete lines rather than slicing mid-statement
  const outputLines: string[] = []
  let total = 0
  for (const line of chunks) {
    if (total + line.length + 1 > maxChars - 35) break
    outputLines.push(line)
    total += line.length + 1
  }
  outputLines.push('... [truncated for token budget]')
  return outputLines.join('\n')
}

interface ResolvedProviderConfig {
  provider: AiProviderName
  apiKey: string
  model: string
  baseUrl: string
}

function resolveAiProviderConfig(
  env: NodeJS.ProcessEnv,
): ResolvedProviderConfig | null {
  const preferred = env.AI_PROVIDER?.trim().toLowerCase()
  const openaiKey = env.OPENAI_API_KEY?.trim()
  const geminiKey = env.GEMINI_API_KEY?.trim()

  const buildOpenAi = (): ResolvedProviderConfig | null =>
    openaiKey
      ? {
          provider: 'openai',
          apiKey: openaiKey,
          model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
          baseUrl: (
            env.OPENAI_BASE_URL?.trim() || DEFAULT_OPENAI_BASE_URL
          ).replace(/\/+$/, ''),
        }
      : null

  const buildGemini = (): ResolvedProviderConfig | null =>
    geminiKey
      ? {
          provider: 'gemini',
          apiKey: geminiKey,
          model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
          baseUrl: (
            env.GEMINI_BASE_URL?.trim() || DEFAULT_GEMINI_BASE_URL
          ).replace(/\/+$/, ''),
        }
      : null

  if (preferred === 'gemini') {
    return buildGemini() ?? buildOpenAi()
  }
  if (preferred === 'openai') {
    return buildOpenAi() ?? buildGemini()
  }

  return buildOpenAi() ?? buildGemini()
}

export interface AiGroundingContext {
  knownFiles: ReadonlySet<string>
  sourceLinesByFile: ReadonlyMap<string, readonly string[]>
  fullSourceLineCounts: ReadonlyMap<string, number>
  diffPatchesByFile: ReadonlyMap<string, string>
  staticStatementsByFile: ReadonlyMap<string, readonly string[]>
  unresolvedImports: readonly string[]
  unresolvedImportSpecifiers?: readonly string[]
}

export interface FocusedAiPromptContext {
  promptText: string
  knownFiles: Set<string>
  includedSourcePaths: string[]
  hasAnalyzableCodeChanges: boolean
  insufficientEvidenceReason?: string
  unresolvedImports: string[]
  grounding: AiGroundingContext
}

/**
 * Builds a token-bounded, focused context containing PR diffs, changed
 * TypeScript code, verified dependency chains, unresolved-import facts, and
 * line-numbered relevant source files.
 */
export function buildFocusedAiContext(
  input: AiAnalysisContextInput,
): FocusedAiPromptContext {
  const sourceByPath = new Map<string, string>()
  const sourceLinesByFile = new Map<string, readonly string[]>()
  const fullSourceLineCounts = new Map<string, number>()

  for (const file of input.sourceFiles) {
    const normalizedPath = normalizeRepoPath(file.path)
    sourceByPath.set(normalizedPath, file.content)
    const lines = file.content.split(/\r?\n/)
    sourceLinesByFile.set(normalizedPath, lines)
    fullSourceLineCounts.set(normalizedPath, lines.length)
  }

  const diffPatchesByFile = new Map<string, string>()
  const focusLinesByFile = new Map<string, number[]>()
  const addFocusLine = (filePath: string, line: number) => {
    const existing = focusLinesByFile.get(filePath) ?? []
    existing.push(line)
    focusLinesByFile.set(filePath, existing)
  }

  for (const diffFile of input.diffFiles) {
    const normalizedDiffPath = normalizeRepoPath(diffFile.filename)
    if (diffFile.patch && diffFile.patch.trim().length > 0) {
      diffPatchesByFile.set(normalizedDiffPath, diffFile.patch)
      for (const hunkLine of parseDiffHunkTargetLines(diffFile.patch)) {
        addFocusLine(normalizedDiffPath, hunkLine)
      }
    }
  }

  const changedTsFiles = input.impactResult.changedFiles.filter(
    (file) => file.analyzed,
  )
  const changedTsFilenames = new Set(
    changedTsFiles.map((file) => normalizeRepoPath(file.filename)),
  )

  const hasMeaningfulTsDiff = input.diffFiles.some((file) => {
    const normalizedPath = normalizeRepoPath(file.filename)
    return (
      changedTsFilenames.has(normalizedPath) &&
      Boolean(file.patch && file.patch.trim().length > 0)
    )
  })
  const hasAddedTsSource = input.diffFiles.some((file) => {
    const normalizedPath = normalizeRepoPath(file.filename)
    return (
      file.status === 'added' &&
      changedTsFilenames.has(normalizedPath) &&
      sourceByPath.has(normalizedPath)
    )
  })

  let insufficientEvidenceReason: string | undefined
  if (changedTsFiles.length === 0) {
    insufficientEvidenceReason =
      'No analyzable TypeScript or TSX file changes were found in this pull request.'
  } else if (!hasMeaningfulTsDiff && !hasAddedTsSource) {
    insufficientEvidenceReason =
      'GitHub did not return diff patches for the changed TypeScript files and no newly added file source was available to determine what changed.'
  }

  const hasAnalyzableCodeChanges =
    changedTsFiles.length > 0 && (hasMeaningfulTsDiff || hasAddedTsSource)

  const knownFiles = new Set<string>()
  for (const file of input.diffFiles) {
    knownFiles.add(normalizeRepoPath(file.filename))
  }
  for (const file of input.impactResult.changedFiles) {
    knownFiles.add(normalizeRepoPath(file.filename))
  }
  for (const file of input.impactResult.impactedFiles) {
    knownFiles.add(normalizeRepoPath(file.filename))
  }
  for (const rel of input.impactResult.dependencyRelationships) {
    knownFiles.add(normalizeRepoPath(rel.sourceFile))
    knownFiles.add(normalizeRepoPath(rel.targetFile))
  }

  const staticStatementsByFile = new Map<string, string[]>()
  const addStaticStatement = (filePath: string, statement: string) => {
    const normalized = normalizeRepoPath(filePath)
    const list = staticStatementsByFile.get(normalized) ?? []
    list.push(statement)
    staticStatementsByFile.set(normalized, list)
  }

  const unresolvedImports: string[] = []
  const unresolvedImportSpecifiers: string[] = []
  for (const changed of input.impactResult.changedFiles) {
    const normalizedChanged = normalizeRepoPath(changed.filename)
    for (const imp of changed.imports) {
      if (imp.importStatement) {
        addStaticStatement(normalizedChanged, imp.importStatement)
      }
      if (
        imp.resolvedPath === null &&
        (imp.importPath === '.' ||
          imp.importPath === '..' ||
          imp.importPath.startsWith('./') ||
          imp.importPath.startsWith('../'))
      ) {
        unresolvedImports.push(
          `${normalizedChanged}:L${imp.line} imports "${imp.importPath}" (not resolved by static analyzer at PR head commit)`,
        )
        unresolvedImportSpecifiers.push(imp.importPath)
        addFocusLine(normalizedChanged, imp.line)
      }
    }
  }

  for (const edge of input.impactResult.dependencyRelationships) {
    const sourceNorm = normalizeRepoPath(edge.sourceFile)
    const targetNorm = normalizeRepoPath(edge.targetFile)
    addFocusLine(sourceNorm, edge.line)
    if (edge.importStatement) {
      addStaticStatement(sourceNorm, edge.importStatement)
      addStaticStatement(targetNorm, edge.importStatement)
    }
  }

  const sections: string[] = []
  let remainingBudget = MAX_TOTAL_CONTEXT_CHARS

  const appendSection = (section: string): boolean => {
    if (remainingBudget <= 0) return false
    const slice =
      section.length <= remainingBudget
        ? section
        : truncateText(section, remainingBudget)
    sections.push(slice)
    remainingBudget -= slice.length
    return true
  }

  appendSection(
    [
      `Repository: ${input.repository}`,
      `PR #${input.pullNumber}: ${input.pullTitle}`,
      `Head SHA: ${input.headSha}`,
    ].join('\n'),
  )

  // Static facts kept explicitly separate from AI inferences
  const staticLines: string[] = [
    '## Verified Static Facts (Tool-Verified)',
    `- Summary: ${input.impactResult.analysisSummary.totalChangedFiles} changed file(s), ${input.impactResult.analysisSummary.totalImpactedFilesCount} additional impacted file(s), ${input.impactResult.analysisSummary.directRelationshipsCount} direct relationship(s), ${input.impactResult.analysisSummary.indirectRelationshipsCount} indirect relationship(s).`,
  ]

  for (const changed of input.impactResult.changedFiles) {
    const exportNames =
      changed.exports.length > 0
        ? changed.exports.map((e) => e.name).join(', ')
        : 'none'
    const note = changed.reason ? ` (${changed.reason})` : ''
    staticLines.push(
      `- Changed file: ${changed.filename} [${changed.status}] | exports: ${exportNames}${note}`,
    )
  }

  if (input.impactResult.changedFileDependencies.length > 0) {
    for (const chain of input.impactResult.changedFileDependencies) {
      const edgeSummaries = chain.evidence
        .map(
          (edge) =>
            `${edge.sourceFile}:L${edge.line} [${edge.importStatement}]`,
        )
        .join(' | ')
      staticLines.push(
        `- Changed-to-Changed (${chain.hopCount} hop): ${chain.dependencyPath.join(' -> ')}${edgeSummaries ? ` :: ${edgeSummaries}` : ''}`,
      )
    }
  }

  for (const impacted of input.impactResult.impactedFiles) {
    for (const chain of impacted.chains) {
      const edgeSummaries = chain.evidence
        .map(
          (edge) =>
            `${edge.sourceFile}:L${edge.line} [${edge.importStatement}]`,
        )
        .join(' | ')
      staticLines.push(
        `- ${chain.relationshipKind.toUpperCase()} (${chain.hopCount} hop): ${chain.dependencyPath.join(' -> ')} :: ${edgeSummaries}`,
      )
    }
  }

  if (
    input.impactResult.changedFileDependencies.length === 0 &&
    input.impactResult.impactedFiles.length === 0
  ) {
    staticLines.push(
      '- Verified dependency connections: None found among files present at PR head commit.',
    )
  }

  if (unresolvedImports.length > 0) {
    staticLines.push(
      '### Analyzer-Unresolved Imports (Not Verified as Application Defects)',
    )
    staticLines.push(
      '- Note: ChangeLens could not resolve these imports at the PR head commit (e.g., untracked files, path aliases, or excluded folders). Distinguish analyzer limitations from broken imports: never claim these are broken application imports without concrete runtime evidence.',
    )
    for (const item of unresolvedImports) {
      staticLines.push(`- ${item}`)
    }
  }

  if (input.impactResult.warnings.length > 0) {
    staticLines.push('### Static Analysis Warnings')
    for (const warning of input.impactResult.warnings) {
      staticLines.push(`- ${warning}`)
    }
  }

  appendSection(staticLines.join('\n'))

  // Changed file metadata & diffs: condense large `added` diffs whose full
  // line-numbered source follows below, preserving budget for `modified` diffs.
  const activeDiffsToRender = input.diffFiles.filter((file) => {
    const norm = normalizeRepoPath(file.filename)
    const isLargeAddedWithSource =
      file.status === 'added' &&
      sourceByPath.has(norm) &&
      (file.patch?.length ?? 0) > 2500
    return Boolean(file.patch) && !isLargeAddedWithSource
  })
  const perDiffBudget = Math.min(
    MAX_PATCH_CHARS_PER_FILE,
    Math.max(
      6000,
      Math.floor(MAX_DIFF_POOL_CHARS / Math.max(1, activeDiffsToRender.length)),
    ),
  )

  const diffLines: string[] = ['## PR Diffs (Changed Code)']
  for (const diffFile of input.diffFiles) {
    const norm = normalizeRepoPath(diffFile.filename)
    const isLargeAddedWithSource =
      diffFile.status === 'added' &&
      sourceByPath.has(norm) &&
      (diffFile.patch?.length ?? 0) > 2500

    let patchContent: string
    if (!diffFile.patch) {
      patchContent = '[No diff patch returned by GitHub]'
    } else if (isLargeAddedWithSource) {
      const lineCount = sourceLinesByFile.get(norm)?.length ?? 0
      patchContent = `[Added file (${lineCount} lines); full line-numbered code included in Source section below.]`
    } else {
      patchContent = truncateText(diffFile.patch, perDiffBudget)
    }

    diffLines.push(
      `### ${diffFile.filename} (${diffFile.status}, +${diffFile.additions}/-${diffFile.deletions})\n\`\`\`diff\n${patchContent}\n\`\`\``,
    )
  }
  appendSection(diffLines.join('\n\n'))

  // Prioritize source code: changed TS files first (highest per-file budget),
  // then direct/indirect reverse dependents, then resolved forward imports.
  const prioritizedEntries: Array<{
    path: string
    tier: 'changed' | 'dependent' | 'supporting'
  }> = []
  const seenPaths = new Set<string>()
  const addPath = (
    filePath: string,
    tier: 'changed' | 'dependent' | 'supporting',
  ) => {
    const normalized = normalizeRepoPath(filePath)
    if (seenPaths.has(normalized) || !sourceByPath.has(normalized)) return
    seenPaths.add(normalized)
    prioritizedEntries.push({ path: normalized, tier })
    knownFiles.add(normalized)
  }

  for (const file of changedTsFiles) addPath(file.filename, 'changed')
  for (const dep of input.impactResult.directDependents) {
    addPath(dep.filename, 'dependent')
  }
  for (const dep of input.impactResult.indirectDependents) {
    addPath(dep.filename, 'dependent')
  }
  const supportingPaths: string[] = []
  for (const file of changedTsFiles) {
    for (const imp of file.imports) {
      if (imp.resolvedPath) {
        supportingPaths.push(imp.resolvedPath)
      }
    }
  }
  // Prioritize types/contracts and guard/service/util/hook helpers ahead of UI siblings and mock fixtures
  supportingPaths.sort((a, b) => {
    const score = (p: string) => {
      const lower = p.toLowerCase()
      if (lower.includes('mock')) return 2
      if (
        lower.includes('/types/') ||
        lower.endsWith('types.ts') ||
        lower.includes('/services/') ||
        lower.includes('/utils/') ||
        lower.includes('/hooks/')
      ) {
        return 0
      }
      return 1
    }
    return score(a) - score(b)
  })
  for (const supPath of supportingPaths) {
    addPath(supPath, 'supporting')
  }

  const includedSourcePaths: string[] = []
  for (const entry of prioritizedEntries) {
    if (remainingBudget < 200) break
    const content = sourceByPath.get(entry.path)
    if (!content) continue

    const tierMaxChars =
      entry.tier === 'changed'
        ? MAX_CHANGED_SOURCE_CHARS
        : entry.tier === 'dependent'
          ? MAX_DEPENDENT_SOURCE_CHARS
          : MAX_SUPPORTING_SOURCE_CHARS

    const focusLines = focusLinesByFile.get(entry.path) ?? []
    const formattedContent = formatSourceWithFocusedLineNumbers(
      content,
      focusLines,
      Math.min(tierMaxChars, remainingBudget),
      entry.tier === 'changed',
    )
    const block = `### Source: ${entry.path}\n\`\`\`typescript\n${formattedContent}\n\`\`\``
    if (appendSection(block)) {
      includedSourcePaths.push(entry.path)
    }
  }

  return {
    promptText: sections.join('\n\n'),
    knownFiles,
    includedSourcePaths,
    hasAnalyzableCodeChanges,
    insufficientEvidenceReason,
    unresolvedImports,
    grounding: {
      knownFiles,
      sourceLinesByFile,
      fullSourceLineCounts,
      diffPatchesByFile,
      staticStatementsByFile,
      unresolvedImports,
      unresolvedImportSpecifiers,
    },
  }
}

const SYSTEM_INSTRUCTION = `You are a careful senior TypeScript and React code reviewer for ChangeLens.
Perform evidence-first behavioral risk analysis from the provided Verified Static Facts, PR Diffs, and Line-Numbered Relevant Source Files.

STRICT QUALITY AND ACCURACY RULES:
1. EVIDENCE-FIRST: Every risk MUST reference actual code from the PR diff or retrieved source files, including exact file path, positive integer line number (matching L<number>: or diff), verbatim code snippet, and a clear explanation connecting that code to a plausible failure. Never invent files, symbols, props, or behaviors.
   - For a mounted stale-response risk, include enough evidence to demonstrate the actual failure path (preferring the effect that starts the request, the request call using the changing dependency such as selectedRepo, and the state update applying the response), rather than merely citing the useEffect dependency array line.
2. CONCRETE FAILURE SCENARIOS & MOUNTED ASYNC RACE REASONING:
   - Do NOT flag ordinary React state (useState), standard effects, or async/fetch calls automatically. Do NOT make generic statements like "multiple state variables may cause inconsistent UI" or "async calls may fail".
   - When analyzing async fetches triggered by changing dependencies (e.g., selectedRepo, selectedPullRequest, search/filter params), inspect whether multiple requests can overlap while the component remains mounted by tracing:
     Request A starts -> user selects B -> Request B completes first -> Request A completes later -> could Request A overwrite B's current state/error/loading UI?
   - Prioritize concrete user-visible stale data or incorrect state overwrites while mounted over speculative unmount warnings.
   - AVOID OUTDATED REACT UNMOUNT WARNINGS: Do NOT automatically report state updates after unmount as memory leaks or runtime errors, and do NOT treat missing useEffect cleanup alone as proof of a behavioral risk. In React 18+, calling setState after unmount is a no-op with no console warning or runtime error. Only report an unmount-related risk when there is concrete evidence of a real user-facing defect or leaked external resource (such as an unremoved event listener, timer/interval, or open socket/subscription).
3. VERIFY EXISTING SAFEGUARDS: Before reporting any race-condition, stale-response, or missing-cancellation risk, trace the complete execution path across changed components and imported helpers:
   request initiation -> signal propagation -> cancellation -> helper behavior -> success callback -> error callback -> state update.
   - Determine whether an older request can actually reach a state update after cancellation.
   - Do NOT assume that the presence of AbortController automatically prevents races; verify that the signal reaches the request and that both success and error callbacks respect cancellation (e.g., via signal.aborted, useEffect cleanup calling .abort(), AbortError handling, or helpers like executeAbortableRequest / isAbortedRequest).
   - If the existing safeguards prevent the scenario, return "risks": [], "regressionTests": [], and "summary": "${INSUFFICIENT_EVIDENCE_MESSAGE}". If the evidence is incomplete, do not invent a risk or claim the implementation is safe.
   - If you still report a race-condition or stale-response risk despite existing safeguards, your "rationale" MUST explain the specific bypass or unprotected execution path showing why the existing safeguard fails to prevent the claimed scenario (for example, a catch branch that ignores AbortError without checking signal.aborted).
4. ACCURATE SEVERITY AND CONFIDENCE:
   - High riskLevel: plausible serious user-facing failure with strong direct code evidence.
   - Medium riskLevel: meaningful potential issue with reasonable evidence.
   - Low riskLevel: limited impact or weaker evidence.
   - NEVER assign High confidence without concrete supporting runtime/diff code evidence.
5. UNRESOLVED IMPORTS: Distinguish an import unresolved by ChangeLens's static analyzer from an actual broken import in the application. Never claim an analyzer-unresolved import is a broken import or missing-module defect without concrete evidence.
6. SPECIFIC REGRESSION TESTS: Every regression test MUST:
   - Identify a specific behavior,
   - Explain exact steps/inputs to reproduce the scenario in "behaviorToTest",
   - State the concrete observable outcome in "expectedResult",
   - Set "relatedRiskTitle" to the exact risk title it addresses.
   - For a stale-response race, explicitly describe this exact sequence: (1) start Selection/Repo A's request and keep it pending, (2) switch to Selection/Repo B while the component remains mounted, (3) resolve B's request first, (4) resolve A's request afterward, and (5) assert in "expectedResult" that B's results remain visible. Avoid contradictory wording such as waiting for A to complete before switching to B, and do NOT merely check console warnings after unmount.
   Avoid generic or repetitive recommendations ("test the application", "verify it works", "check UI rendering"). Never claim tests were executed.
7. INSUFFICIENT EVIDENCE: If the source code does not support a meaningful behavioral risk, return "risks": [], "regressionTests": [], and "summary": "${INSUFFICIENT_EVIDENCE_MESSAGE}". Do not invent risks merely to populate the report.
8. Separate AI-inferred behavioral risks from tool-verified static dependency facts, frame risks as potential issues (not confirmed bugs), and never output numerical risk scores.

Respond strictly with valid JSON matching this exact schema:
{
  "summary": "1-2 sentence plain-English summary of potential behavioral impact, or '${INSUFFICIENT_EVIDENCE_MESSAGE}'.",
  "insufficientEvidenceNote": "Optional note if evidence is limited or unresolved analyzer imports limit visibility.",
  "risks": [
    {
      "title": "Short specific risk title",
      "description": "Concrete failure scenario describing trigger, code interaction, and user-facing impact",
      "rationale": "Step-by-step explanation connecting the cited code lines to the potential failure",
      "affectedFiles": ["exact/repo/path.tsx"],
      "evidence": [
        {
          "file": "exact/repo/path.tsx",
          "line": 12,
          "snippet": "Exact verbatim code snippet from diff or L<line> source"
        }
      ],
      "riskLevel": "High | Medium | Low",
      "confidence": "High | Medium | Low"
    }
  ],
  "regressionTests": [
    {
      "title": "Specific regression test title",
      "targetFiles": ["exact/repo/path.tsx"],
      "behaviorToTest": "Exact user/function condition, inputs, and reproduction steps",
      "expectedResult": "Concrete expected output, state, or UI/API behavior",
      "relatedRiskTitle": "Exact matching risk title",
      "priority": "High | Medium | Low"
    }
  ]
}`

function stripMarkdownCodeFences(rawText: string): string {
  const trimmed = rawText.trim()
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenceMatch ? fenceMatch[1].trim() : trimmed
}

function normalizeLevel(value: unknown): RiskSeverity | null {
  if (typeof value !== 'string') return null
  const normalized =
    value.trim().charAt(0).toUpperCase() + value.trim().slice(1).toLowerCase()
  return VALID_LEVELS.has(normalized as RiskSeverity)
    ? (normalized as RiskSeverity)
    : null
}

const GENERIC_TEST_PATTERNS: readonly RegExp[] = [
  /^(test|verify|check|validate|ensure)\s+(the\s+)?(app|application|pr|pull request|code|changes?|functionality|feature|ui|everything|it)\.?$/i,
  /^(make sure|verify|check|ensure)\s+(that\s+)?(it|everything|the app|the application|the component|the ui|the code)\s+(works|runs|renders|builds|passes|functions)(\s+correctly|\s+properly|\s+as expected|\s+without errors)?\.?$/i,
  /^(verify|check|test)\s+that\s+[\w\s.-]{1,40}\s+(works|renders|behaves|functions)\s+(correctly|properly|as expected|without errors)\.?$/i,
  /^(run|execute|perform)\s+(manual\s+|regression\s+|unit\s+)?tests?\.?$/i,
  /^no regressions?\.?$/i,
]

const GENERIC_RISK_PATTERNS: readonly RegExp[] = [
  /multiple\s+(react\s+)?state\s+variables?\s+(may|could|might)\s+(cause|lead to)\s+(inconsistent|unexpected)\s+(ui|state|behavior)/i,
  /^(ordinary|standard)?\s*(react\s+)?(state|useState|useEffect|async(\s+calls?)?|promises?)\s+(may|could|might)\s+(fail|cause\s+(issues|bugs|errors|unexpected behavior))/i,
  /^(the\s+)?(changes?|code|component)\s+(may|could|might)\s+(break|cause issues|introduce bugs|affect stability)\.?$/i,
]

function isImportOrTypeOnlySnippet(snippet: string): boolean {
  const normalized = normalizeWhitespace(snippet)
  return (
    /^(import|export\s+type|import\s+type)\b/.test(normalized) ||
    /^export\s+\{[^}]+\}\s+from\s+['"]/.test(normalized) ||
    /^type\s+\w+\s*=/.test(normalized) ||
    /^interface\s+\w+/.test(normalized)
  )
}

const UNMOUNT_STATE_WARNING_PATTERN =
  /(unmounted\s+component|component\s+unmounts?|after\s+unmount(ing)?|upon\s+unmount)/i

const REAL_RESOURCE_LEAK_OR_MOUNTED_OVERWRITE_PATTERN =
  /(addeventlistener|event\s+listener|setinterval|websocket|eventsource|subscription|observer|switch(es|ing)?\s+(to|between|from|repo|selection|pr)|overwrite\s+(newer|current|selected)|remains?\s+mounted)/i

const UNMOUNT_CONSOLE_ONLY_TEST_PATTERN =
  /(unmount(s|ed|ing)?[\s\S]*?(console|warning|warnings|memory\s+leak))|(no\s+(errors?\s+or\s+)?warnings?\s+in\s+the\s+console[\s\S]*?unmount)/i

/**
 * Rejects speculative React <=17 "state update on unmounted component"
 * console-warning / memory-leak claims that do not describe a real mounted
 * stale-response overwrite or an actual leaked external resource.
 */
function isOutdatedUnmountWarningRisk(
  title: string,
  description: string,
  rationale: string,
): boolean {
  const combined = `${title} ${description} ${rationale}`
  if (!UNMOUNT_STATE_WARNING_PATTERN.test(combined)) {
    return false
  }
  if (REAL_RESOURCE_LEAK_OR_MOUNTED_OVERWRITE_PATTERN.test(combined)) {
    return false
  }
  return /(state\s+updates?|setstate|set[A-Z]\w*|memory\s+leaks?|console\s+warnings?|warnings?\s+in\s+the\s+console|cleanup\s+function)/i.test(
    combined,
  )
}

function isUnmountConsoleOnlyTest(
  title: string,
  behaviorToTest: string,
  expectedResult: string,
): boolean {
  const combined = `${title} ${behaviorToTest} ${expectedResult}`
  if (REAL_RESOURCE_LEAK_OR_MOUNTED_OVERWRITE_PATTERN.test(combined)) {
    return false
  }
  return UNMOUNT_CONSOLE_ONLY_TEST_PATTERN.test(combined)
}

function isGenericRiskExplanation(
  title: string,
  description: string,
  rationale: string,
): boolean {
  const normDesc = normalizeWhitespace(description)
  const normRat = normalizeWhitespace(rationale)
  const normTitle = normalizeWhitespace(title)

  if (normDesc.length < 20 || normRat.length < 20) {
    return true
  }
  if (normDesc.toLowerCase() === normRat.toLowerCase()) {
    return true
  }

  return (
    GENERIC_RISK_PATTERNS.some((p) => p.test(normTitle)) ||
    GENERIC_RISK_PATTERNS.some((p) => p.test(normDesc)) ||
    GENERIC_RISK_PATTERNS.some((p) => p.test(normRat))
  )
}

const ASYNC_RACE_CLAIM_PATTERN =
  /(race condition|stale\s+(state|data|response|result|update)|outdated\s+(data|response|result|state)|older\s+(request|response)|previous\s+request|overwrite\s+(newer|current)|not\s+cancel(l)?ed|unmounted\s+component)/i

const VISIBLE_CANCELLATION_SAFEGUARD_PATTERN =
  /(new\s+AbortController\b|\.abort\s*\(|signal\.aborted|executeAbortableRequest|isAbortedRequest)/

const SAFEGUARD_ACKNOWLEDGMENT_PATTERN =
  /(abortcontroller|abort\(\)|\.abort\b|signal\.aborted|aborterror|abort\s+guard|cancellation|cleanup|executeabortablerequest|isabortedrequest)/i

const SUBSTANTIVE_BYPASS_PATH_PATTERN =
  /(only\s+(ignores?|checks?|handles?)|does\s+not\s+(check|guard|clear|cancel|abort)|fails?\s+to\s+(check|guard|clear|cancel|abort)|lacks?\s+(an?\s+)?(abort|cancellation|signal)|missing\s+(an?\s+)?(abort|cancellation|signal)|non-?aborterror|other\s+error|githubapierror|catch\s+(block|handler)|\.catch\b|bypass(es|ed|ing)?|unguarded|unprotected|not\s+cleared|uncancel(l)?ed\s+(timer|timeout)|settimeout)/i

const CLAIMS_MISSING_SIGNAL_CHECK_PATTERN =
  /((without\s+checking|does\s+not\s+check|fails?\s+to\s+check|never\s+checks?|lacks?\s+(an?\s+)?(abort|signal)\s+(check|guard)|missing\s+(an?\s+)?(abort|signal)\s+(check|guard))[\s\S]{0,60}(signal|abort))|((signal|abort)[\s\S]{0,40}(not\s+checked|unchecked))/i

function containsAwaitInCurrentFunction(node: ts.Node): boolean {
  let found = false
  function visit(current: ts.Node): void {
    if (found) return
    if (ts.isAwaitExpression(current)) {
      found = true
      return
    }
    if (current !== node && ts.isFunctionLike(current)) {
      return
    }
    ts.forEachChild(current, visit)
  }
  visit(node)
  return found
}

function expressionGuaranteesNotAbortedAfterEarlyReturn(
  expr: ts.Expression,
  sf: ts.SourceFile,
): boolean {
  if (ts.isParenthesizedExpression(expr)) {
    return expressionGuaranteesNotAbortedAfterEarlyReturn(expr.expression, sf)
  }
  if (
    ts.isBinaryExpression(expr) &&
    expr.operatorToken.kind === ts.SyntaxKind.BarBarToken
  ) {
    return (
      expressionGuaranteesNotAbortedAfterEarlyReturn(expr.left, sf) ||
      expressionGuaranteesNotAbortedAfterEarlyReturn(expr.right, sf)
    )
  }
  if (
    ts.isPropertyAccessExpression(expr) &&
    expr.name.text === 'aborted' &&
    /(^|\.)signal$/.test(expr.expression.getText(sf).trim())
  ) {
    return true
  }
  if (
    ts.isCallExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'isAbortedRequest'
  ) {
    return true
  }
  return false
}

function isEarlyReturnAbortGuardStatement(
  stmt: ts.Statement,
  sf: ts.SourceFile,
): boolean {
  if (!ts.isIfStatement(stmt)) return false
  const thenStmt = stmt.thenStatement
  const returnsEarly =
    ts.isReturnStatement(thenStmt) ||
    (ts.isBlock(thenStmt) &&
      thenStmt.statements.length > 0 &&
      ts.isReturnStatement(
        thenStmt.statements[thenStmt.statements.length - 1],
      ))
  if (!returnsEarly) return false
  return expressionGuaranteesNotAbortedAfterEarlyReturn(stmt.expression, sf)
}

/**
 * Uses the TypeScript AST to check whether a cited statement line is directly
 * preceded in the same block by an early-return abort guard (`if (signal.aborted) return`
 * or `if (isAbortedRequest(...)) return`) with no intervening `await`.
 */
export function hasPrecedingBlockAbortGuard(
  sourceText: string,
  targetLine: number,
  filePath: string,
): boolean {
  if (!sourceText || !Number.isInteger(targetLine) || targetLine <= 0) {
    return false
  }

  const scriptKind = filePath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : filePath.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : ts.ScriptKind.TS
  const sf = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  )

  let innermostBlock: ts.Block | null = null
  let innermostStmtIndex = -1

  function visit(node: ts.Node): void {
    if (ts.isBlock(node)) {
      for (let i = 0; i < node.statements.length; i++) {
        const stmt = node.statements[i]
        const startLine =
          sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
        const endLine = sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1
        if (targetLine >= startLine && targetLine <= endLine) {
          innermostBlock = node
          innermostStmtIndex = i
          break
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)

  if (!innermostBlock || innermostStmtIndex <= 0) {
    return false
  }

  const block: ts.Block = innermostBlock
  for (let i = innermostStmtIndex - 1; i >= 0; i--) {
    const prevStmt = block.statements[i]
    if (isEarlyReturnAbortGuardStatement(prevStmt, sf)) {
      return true
    }
    if (containsAwaitInCurrentFunction(prevStmt)) {
      break
    }
  }

  return false
}

/**
 * Checks whether a race-condition, stale-response, or missing-cancellation risk
 * ignores visible cancellation safeguards in the grounded source context without
 * explaining a specific unprotected path or bypass mechanism, or claims a
 * missing signal/abort check that is directly contradicted by a same-block
 * TypeScript AST early-return abort guard.
 */
function ignoresExistingCancellationSafeguard(
  title: string,
  description: string,
  rationale: string,
  affectedFiles: readonly string[],
  evidence: readonly AiRiskEvidence[],
  grounding?: AiGroundingContext,
): boolean {
  if (!grounding) return false

  if (!ASYNC_RACE_CLAIM_PATTERN.test(`${title} ${description}`)) {
    return false
  }

  const candidateFiles = new Set([
    ...affectedFiles,
    ...evidence.map((ev) => ev.file),
  ])

  let hasVisibleSafeguard = false
  for (const filePath of candidateFiles) {
    const sourceText = grounding.sourceLinesByFile.get(filePath)?.join('\n') ?? ''
    const diffText = grounding.diffPatchesByFile.get(filePath) ?? ''
    if (
      VISIBLE_CANCELLATION_SAFEGUARD_PATTERN.test(sourceText) ||
      VISIBLE_CANCELLATION_SAFEGUARD_PATTERN.test(diffText)
    ) {
      hasVisibleSafeguard = true
      break
    }
  }

  if (!hasVisibleSafeguard) {
    return false
  }

  const reasoningText = `${description} ${rationale}`
  const acknowledgesSafeguard =
    SAFEGUARD_ACKNOWLEDGMENT_PATTERN.test(reasoningText)
  const explainsSpecificBypass =
    SUBSTANTIVE_BYPASS_PATH_PATTERN.test(reasoningText)

  // Require both awareness of the existing safeguard and a substantive
  // explanation of the specific bypass/unprotected branch.
  if (!(acknowledgesSafeguard && explainsSpecificBypass)) {
    return true
  }

  // Targeted AST verification: if the AI claims a cited statement runs without
  // checking signal/abort state, reject when the enclosing TS block has a
  // preceding early-return abort guard with no intervening await.
  if (CLAIMS_MISSING_SIGNAL_CHECK_PATTERN.test(reasoningText)) {
    for (const ev of evidence) {
      if (typeof ev.line !== 'number') continue
      const sourceLines = grounding.sourceLinesByFile.get(ev.file)
      if (!sourceLines) continue
      if (
        hasPrecedingBlockAbortGuard(sourceLines.join('\n'), ev.line, ev.file)
      ) {
        return true
      }
    }
  }

  return false
}

function isSpuriousUnresolvedImportRisk(
  title: string,
  description: string,
  rationale: string,
  evidence: readonly AiRiskEvidence[],
  grounding?: AiGroundingContext,
): boolean {
  if (!grounding?.unresolvedImportSpecifiers?.length) {
    return false
  }

  const allEvidenceImportOnly = evidence.every((ev) =>
    isImportOrTypeOnlySnippet(ev.snippet),
  )
  if (!allEvidenceImportOnly) {
    return false
  }

  const combinedText = `${title} ${description} ${rationale}`.toLowerCase()
  const mentionsUnresolvedSpecifier = grounding.unresolvedImportSpecifiers.some(
    (spec) => combinedText.includes(spec.toLowerCase()),
  )
  const claimsBrokenModule =
    /(broken import|missing module|missing file|cannot find module|module not found|unresolved import|does not exist|not found at.*commit|fail to compile|build failure)/i.test(
      combinedText,
    )

  return mentionsUnresolvedSpecifier || claimsBrokenModule
}

function calibrateSeverityAndConfidence(
  rawRiskLevel: RiskSeverity,
  rawConfidence: ConfidenceLevel,
  evidence: readonly AiRiskEvidence[],
  grounding?: AiGroundingContext,
): { riskLevel: RiskSeverity; confidence: ConfidenceLevel } {
  const runtimeSnippets = evidence.filter(
    (ev) => !isImportOrTypeOnlySnippet(ev.snippet),
  )

  if (runtimeSnippets.length === 0) {
    // Import-only or type-only evidence cannot justify High/Medium severity or High confidence
    return {
      riskLevel: 'Low',
      confidence: 'Low',
    }
  }

  let confidence = rawConfidence
  let riskLevel = rawRiskLevel

  const hasSubstantiveSnippet = runtimeSnippets.some(
    (ev) => normalizeWhitespace(ev.snippet).length >= 15,
  )
  const hasDiffOverlap = grounding
    ? runtimeSnippets.some((ev) => {
        const patch = grounding.diffPatchesByFile.get(ev.file)
        return patch
          ? normalizeWhitespace(patch).includes(normalizeWhitespace(ev.snippet))
          : false
      })
    : true

  if (confidence === 'High' && !hasSubstantiveSnippet) {
    confidence = 'Medium'
  }

  if (
    riskLevel === 'High' &&
    !hasDiffOverlap &&
    runtimeSnippets.length < 2
  ) {
    riskLevel = 'Medium'
    if (confidence === 'High') {
      confidence = 'Medium'
    }
  }

  return { riskLevel, confidence }
}

function isGenericRegressionTest(
  title: string,
  behaviorToTest: string,
  expectedResult: string,
): boolean {
  const normBehavior = normalizeWhitespace(behaviorToTest)
  const normExpected = normalizeWhitespace(expectedResult)
  const normTitle = normalizeWhitespace(title)

  if (normBehavior.length < 20 || normExpected.length < 15) {
    return true
  }
  if (normBehavior.split(' ').length < 4 || normExpected.split(' ').length < 3) {
    return true
  }
  if (normBehavior.toLowerCase() === normExpected.toLowerCase()) {
    return true
  }

  if (isUnmountConsoleOnlyTest(title, behaviorToTest, expectedResult)) {
    return true
  }

  return (
    GENERIC_TEST_PATTERNS.some((pattern) => pattern.test(normTitle)) ||
    GENERIC_TEST_PATTERNS.some((pattern) => pattern.test(normBehavior)) ||
    GENERIC_TEST_PATTERNS.some((pattern) => pattern.test(normExpected))
  )
}

function stripPromptFormattingPrefixes(text: string): string {
  const cleanedLines = text
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('@@'))
    .map((line) =>
      line
        .replace(/^\s*L\d+:\s*/, '')
        .replace(/^[+-](?![+-=])\s?/, ''),
    )
  return normalizeWhitespace(cleanedLines.join(' '))
}

function isEvidenceGrounded(
  evFile: string,
  line: number,
  snippet: string,
  grounding?: AiGroundingContext,
): boolean {
  const normalizedSnippet = stripPromptFormattingPrefixes(snippet)
  if (normalizedSnippet.length < 4) {
    return false
  }
  if (!grounding) {
    return true
  }

  const diffPatch = grounding.diffPatchesByFile.get(evFile)
  const inDiff = diffPatch
    ? normalizeWhitespace(diffPatch).includes(normalizedSnippet) ||
      stripPromptFormattingPrefixes(diffPatch).includes(normalizedSnippet)
    : false

  const staticStatements = grounding.staticStatementsByFile.get(evFile)
  const inStatic = staticStatements
    ? staticStatements.some((stmt) =>
        normalizeWhitespace(stmt).includes(normalizedSnippet),
      )
    : false

  const sourceLines = grounding.sourceLinesByFile.get(evFile)
  const fullLineCount = grounding.fullSourceLineCounts.get(evFile)
  if (fullLineCount !== undefined && line > fullLineCount && !inDiff) {
    return false
  }

  const inSource = sourceLines
    ? normalizeWhitespace(sourceLines.join(' ')).includes(normalizedSnippet)
    : false

  return inDiff || inStatic || inSource
}

const BEHAVIORAL_STOPWORDS = new Set([
  'with',
  'from',
  'that',
  'this',
  'when',
  'then',
  'into',
  'have',
  'been',
  'will',
  'could',
  'should',
  'would',
  'does',
  'only',
  'after',
  'before',
  'file',
  'files',
  'component',
  'components',
  'function',
  'functions',
  'method',
  'code',
  'change',
  'changes',
  'changed',
  'potential',
  'issue',
  'issues',
  'risk',
  'risks',
  'state',
  'error',
  'errors',
  'async',
  'response',
  'responses',
  'data',
  'props',
  'type',
  'types',
  'test',
  'verify',
  'check',
  'ensure',
  'result',
  'results',
  'between',
  'across',
  'during',
  'while',
  'without',
  'calls',
  'calling',
  'call',
  'expect',
  'expected',
])

function extractBehavioralTokens(text: string): Set<string> {
  const rawTokens = text.toLowerCase().match(/[a-z0-9_]{5,}/g) ?? []
  const tokens = new Set<string>()
  for (const token of rawTokens) {
    if (!BEHAVIORAL_STOPWORDS.has(token)) {
      tokens.add(token)
    }
  }
  return tokens
}

function hasSpecificMatchingTest(
  riskTitle: string,
  riskDescription: string,
  affectedFiles: readonly string[],
  evidenceFiles: readonly string[],
  validatedTests: readonly AiRegressionTestRecommendation[],
): boolean {
  const normalizedRiskTitle = riskTitle.trim().toLowerCase()

  // Tier 1 (preferred): exact relatedRiskTitle match
  if (
    validatedTests.some(
      (testItem) =>
        Boolean(testItem.relatedRiskTitle) &&
        testItem.relatedRiskTitle!.trim().toLowerCase() === normalizedRiskTitle,
    )
  ) {
    return true
  }

  // Tier 2 (validated fallback): non-generic test must share target files AND
  // testItem.behaviorToTest must concretely relate to the risk's scenario.
  const riskFileSet = new Set([...affectedFiles, ...evidenceFiles])
  const riskConceptTokens = extractBehavioralTokens(
    `${riskTitle} ${riskDescription}`,
  )

  return validatedTests.some((testItem) => {
    const sharesFile = testItem.targetFiles.some((target) =>
      riskFileSet.has(target),
    )
    if (!sharesFile) return false

    const behaviorTokens = extractBehavioralTokens(
      `${testItem.behaviorToTest} ${testItem.relatedRiskTitle ?? ''}`,
    )

    let overlapCount = 0
    for (const token of riskConceptTokens) {
      if (behaviorTokens.has(token)) {
        overlapCount++
        if (overlapCount >= 2) {
          return true
        }
      }
    }

    return false
  })
}

/**
 * Parses and validates raw JSON returned by the AI provider, enforcing strict
 * schema requirements, grounding file paths and code snippets, requiring line
 * references and specific regression tests per risk, and rejecting unsupported
 * or generic output.
 */
export function parseAndValidateAiResponse(
  rawText: string,
  knownFiles: ReadonlySet<string>,
  metadata: { provider: AiProviderName; model: string },
  grounding?: AiGroundingContext,
): AiAnalysisResult {
  const rejectionReasons = new Set<AiValidationRejectionReason>()

  let parsed: unknown
  try {
    parsed = JSON.parse(stripMarkdownCodeFences(rawText))
  } catch {
    return {
      status: 'error',
      provider: metadata.provider,
      model: metadata.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_INVALID_RESPONSE',
      errorMessage: AI_INCOMPLETE_VALIDATION_MESSAGE,
      validationRejectionReasons: ['malformed_json'],
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      status: 'error',
      provider: metadata.provider,
      model: metadata.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_INVALID_RESPONSE',
      errorMessage: AI_INCOMPLETE_VALIDATION_MESSAGE,
      validationRejectionReasons: ['invalid_structure'],
    }
  }

  const obj = parsed as Record<string, unknown>
  if (
    typeof obj.summary !== 'string' ||
    !obj.summary.trim() ||
    !Array.isArray(obj.risks) ||
    !Array.isArray(obj.regressionTests)
  ) {
    return {
      status: 'error',
      provider: metadata.provider,
      model: metadata.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_INVALID_RESPONSE',
      errorMessage: AI_INCOMPLETE_VALIDATION_MESSAGE,
      validationRejectionReasons: ['invalid_structure'],
    }
  }

  // Validate and deduplicate regression tests first so every risk can be checked
  // for at least one specific, non-generic regression test with an expected result.
  const validatedTests: AiRegressionTestRecommendation[] = []
  const seenTestKeys = new Set<string>()
  let invalidTestCount = 0

  for (let i = 0; i < obj.regressionTests.length; i++) {
    const item = obj.regressionTests[i]
    if (typeof item !== 'object' || item === null) {
      invalidTestCount++
      rejectionReasons.add('invalid_structure')
      continue
    }

    const t = item as Record<string, unknown>
    const priority = normalizeLevel(t.priority) ?? 'Medium'

    if (
      typeof t.title !== 'string' ||
      !t.title.trim() ||
      typeof t.behaviorToTest !== 'string' ||
      !t.behaviorToTest.trim() ||
      typeof t.expectedResult !== 'string' ||
      !t.expectedResult.trim()
    ) {
      invalidTestCount++
      rejectionReasons.add('invalid_structure')
      continue
    }

    const title = t.title.trim()
    const behaviorToTest = t.behaviorToTest.trim()
    const expectedResult = t.expectedResult.trim()

    if (isGenericRegressionTest(title, behaviorToTest, expectedResult)) {
      invalidTestCount++
      rejectionReasons.add('generic_test')
      continue
    }

    const targetFiles = Array.isArray(t.targetFiles)
      ? t.targetFiles
          .filter((f): f is string => typeof f === 'string')
          .map((f) => normalizeRepoPath(f))
          .filter((f) => knownFiles.has(f))
      : []

    if (targetFiles.length === 0) {
      invalidTestCount++
      rejectionReasons.add('ungrounded_file')
      continue
    }

    const uniqueTargetFiles = Array.from(new Set(targetFiles))
    const dedupKey = `${normalizeWhitespace(title).toLowerCase()}|${normalizeWhitespace(behaviorToTest).toLowerCase()}|${normalizeWhitespace(expectedResult).toLowerCase()}`
    if (seenTestKeys.has(dedupKey)) {
      continue
    }
    seenTestKeys.add(dedupKey)

    validatedTests.push({
      id: `ai-test-${validatedTests.length + 1}`,
      title,
      targetFiles: uniqueTargetFiles,
      behaviorToTest,
      expectedResult,
      relatedRiskTitle:
        typeof t.relatedRiskTitle === 'string' && t.relatedRiskTitle.trim()
          ? t.relatedRiskTitle.trim()
          : undefined,
      priority,
    })
  }

  const validatedRisks: AiRiskItem[] = []
  const seenRiskKeys = new Set<string>()
  let invalidRiskCount = 0

  for (let i = 0; i < obj.risks.length; i++) {
    const item = obj.risks[i]
    if (typeof item !== 'object' || item === null) {
      invalidRiskCount++
      rejectionReasons.add('invalid_structure')
      continue
    }

    const r = item as Record<string, unknown>
    const riskLevel = normalizeLevel(r.riskLevel)
    const confidence = normalizeLevel(r.confidence)

    if (
      typeof r.title !== 'string' ||
      !r.title.trim() ||
      typeof r.description !== 'string' ||
      !r.description.trim() ||
      typeof r.rationale !== 'string' ||
      !r.rationale.trim() ||
      !riskLevel ||
      !confidence ||
      !Array.isArray(r.affectedFiles)
    ) {
      invalidRiskCount++
      rejectionReasons.add('invalid_structure')
      continue
    }

    const title = r.title.trim()
    const description = r.description.trim()
    const rationale = r.rationale.trim()

    if (isOutdatedUnmountWarningRisk(title, description, rationale)) {
      invalidRiskCount++
      rejectionReasons.add('outdated_unmount_warning')
      continue
    }

    if (isGenericRiskExplanation(title, description, rationale)) {
      invalidRiskCount++
      rejectionReasons.add('generic_risk')
      continue
    }

    const groundedFiles = Array.from(
      new Set(
        r.affectedFiles
          .filter((f): f is string => typeof f === 'string')
          .map((f) => normalizeRepoPath(f))
          .filter((f) => knownFiles.has(f)),
      ),
    )

    if (groundedFiles.length === 0) {
      invalidRiskCount++
      rejectionReasons.add('ungrounded_file')
      continue
    }

    const rawEvidence = Array.isArray(r.evidence) ? r.evidence : []
    const groundedEvidence: AiRiskEvidence[] = []
    let sawMissingLineOrFile = false
    let sawUngroundedSnippet = false

    for (const ev of rawEvidence) {
      if (typeof ev !== 'object' || ev === null) continue
      const evObj = ev as Record<string, unknown>
      if (
        typeof evObj.file !== 'string' ||
        typeof evObj.snippet !== 'string' ||
        !evObj.snippet.trim() ||
        typeof evObj.line !== 'number' ||
        !Number.isInteger(evObj.line) ||
        evObj.line <= 0
      ) {
        sawMissingLineOrFile = true
        continue
      }
      const evFile = normalizeRepoPath(evObj.file)
      if (!knownFiles.has(evFile)) {
        sawMissingLineOrFile = true
        continue
      }

      const snippet = stripPromptFormattingPrefixes(evObj.snippet)
      if (!isEvidenceGrounded(evFile, evObj.line, evObj.snippet, grounding)) {
        sawUngroundedSnippet = true
        continue
      }

      groundedEvidence.push({
        file: evFile,
        line: evObj.line,
        snippet,
      })
    }

    if (groundedEvidence.length === 0) {
      invalidRiskCount++
      rejectionReasons.add(
        sawUngroundedSnippet
          ? 'ungrounded_snippet'
          : 'missing_evidence_or_line',
      )
      if (sawMissingLineOrFile && !sawUngroundedSnippet) {
        rejectionReasons.add('missing_evidence_or_line')
      }
      continue
    }

    if (
      isSpuriousUnresolvedImportRisk(
        title,
        description,
        rationale,
        groundedEvidence,
        grounding,
      )
    ) {
      invalidRiskCount++
      rejectionReasons.add('unresolved_import_claim')
      continue
    }

    if (
      ignoresExistingCancellationSafeguard(
        title,
        description,
        rationale,
        groundedFiles,
        groundedEvidence,
        grounding,
      )
    ) {
      invalidRiskCount++
      rejectionReasons.add('ignored_existing_safeguard')
      continue
    }

    const evidenceFiles = groundedEvidence.map((ev) => ev.file)
    if (
      !hasSpecificMatchingTest(
        title,
        description,
        groundedFiles,
        evidenceFiles,
        validatedTests,
      )
    ) {
      invalidRiskCount++
      rejectionReasons.add('missing_matching_test')
      continue
    }

    const riskDedupKey = `${normalizeWhitespace(title).toLowerCase()}|${groundedFiles.join(',')}`
    if (seenRiskKeys.has(riskDedupKey)) {
      continue
    }
    seenRiskKeys.add(riskDedupKey)

    const calibrated = calibrateSeverityAndConfidence(
      riskLevel,
      confidence,
      groundedEvidence,
      grounding,
    )

    validatedRisks.push({
      id: `ai-risk-${validatedRisks.length + 1}`,
      title,
      description,
      rationale,
      affectedFiles: groundedFiles,
      evidence: groundedEvidence,
      riskLevel: calibrated.riskLevel,
      confidence: calibrated.confidence,
    })
  }

  if (
    (obj.risks.length > 0 && validatedRisks.length === 0 && invalidRiskCount > 0) ||
    (obj.regressionTests.length > 0 &&
      validatedTests.length === 0 &&
      invalidTestCount > 0)
  ) {
    return {
      status: 'error',
      provider: metadata.provider,
      model: metadata.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_INVALID_RESPONSE',
      errorMessage: AI_INCOMPLETE_VALIDATION_MESSAGE,
      validationRejectionReasons: Array.from(rejectionReasons).sort(),
    }
  }

  let insufficientEvidenceNote =
    typeof obj.insufficientEvidenceNote === 'string' &&
    obj.insufficientEvidenceNote.trim()
      ? obj.insufficientEvidenceNote.trim()
      : undefined

  if (
    !insufficientEvidenceNote &&
    grounding &&
    grounding.unresolvedImports.length > 0
  ) {
    insufficientEvidenceNote = `${INSUFFICIENT_EVIDENCE_MESSAGE} (${grounding.unresolvedImports.length} relative import(s) were not found at the PR head commit by the static analyzer and remain unverified.)`
  } else if (!insufficientEvidenceNote && validatedRisks.length === 0) {
    insufficientEvidenceNote = INSUFFICIENT_EVIDENCE_MESSAGE
  }

  return {
    status: 'completed',
    provider: metadata.provider,
    model: metadata.model,
    summary: obj.summary.trim(),
    insufficientEvidenceNote,
    risks: validatedRisks,
    regressionTests: validatedTests,
    generatedAt: new Date().toISOString(),
  }
}

async function callOpenAiProvider(
  config: ResolvedProviderConfig,
  userPrompt: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<string> {
  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_INSTRUCTION },
        { role: 'user', content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!response.ok) {
    throw { status: response.status, provider: 'openai' }
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw { code: 'AI_EMPTY_RESPONSE', provider: 'openai' }
  }
  return content
}

async function callGeminiProvider(
  config: ResolvedProviderConfig,
  userPrompt: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<string> {
  const url = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!response.ok) {
    throw { status: response.status, provider: 'gemini' }
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> }
    }>
  }
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text
  if (typeof content !== 'string' || !content.trim()) {
    throw { code: 'AI_EMPTY_RESPONSE', provider: 'gemini' }
  }
  return content
}

function mapProviderError(
  error: unknown,
  config: ResolvedProviderConfig,
): AiAnalysisResult {
  const status =
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
      ? (error as { status: number }).status
      : undefined

  if (status === 429) {
    return {
      status: 'error',
      provider: config.provider,
      model: config.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_RATE_LIMITED',
      errorMessage:
        'AI provider rate limit reached. Static impact results are still valid; try again shortly.',
    }
  }

  if (status === 401 || status === 403) {
    return {
      status: 'error',
      provider: config.provider,
      model: config.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_AUTH_FAILED',
      errorMessage:
        'AI provider authentication failed. Check the configured backend API key.',
    }
  }

  if (
    error instanceof DOMException &&
    (error.name === 'TimeoutError' || error.name === 'AbortError')
  ) {
    return {
      status: 'error',
      provider: config.provider,
      model: config.model,
      summary: '',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_TIMEOUT',
      errorMessage: 'AI analysis request timed out before completing.',
    }
  }

  return {
    status: 'error',
    provider: config.provider,
    model: config.model,
    summary: '',
    risks: [],
    regressionTests: [],
    errorCode: 'AI_REQUEST_FAILED',
    errorMessage: status
      ? `AI provider request failed (HTTP ${status}).`
      : 'Unable to reach AI provider for risk analysis.',
  }
}

/**
 * Runs AI-powered behavioral risk analysis and regression-test recommendations
 * from focused PR diffs, static dependency paths, and impacted source code.
 * Gracefully handles missing credentials, skipped non-TS PRs, rate limits,
 * provider failures, and malformed responses without exposing secrets.
 */
export async function analyzePullRequestRisksWithAi(
  input: AiAnalysisContextInput,
  options: AiFetchOptions = {},
): Promise<AiAnalysisResult> {
  const env = options.env ?? process.env
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  const context = buildFocusedAiContext(input)

  if (!context.hasAnalyzableCodeChanges) {
    const isNonTsOnly =
      input.impactResult.analysisSummary.analyzedChangedTsFiles === 0
    return {
      status: 'skipped',
      summary: isNonTsOnly
        ? 'No analyzable TypeScript or TSX code diff was found in this pull request, so AI behavioral risk analysis was skipped.'
        : INSUFFICIENT_EVIDENCE_MESSAGE,
      insufficientEvidenceNote:
        context.insufficientEvidenceReason ??
        'Static and AI code risk analysis focus on TypeScript/TSX code changes.',
      risks: [],
      regressionTests: [],
    }
  }

  const config = resolveAiProviderConfig(env)
  if (!config) {
    return {
      status: 'not_configured',
      summary:
        'AI risk analysis is not configured on the backend. Set OPENAI_API_KEY or GEMINI_API_KEY in server/.env to enable AI insights.',
      risks: [],
      regressionTests: [],
      errorCode: 'AI_NOT_CONFIGURED',
    }
  }

  try {
    const rawContent =
      config.provider === 'openai'
        ? await callOpenAiProvider(config, context.promptText, fetchImpl, timeoutMs)
        : await callGeminiProvider(config, context.promptText, fetchImpl, timeoutMs)

    const validationResult = parseAndValidateAiResponse(
      rawContent,
      context.knownFiles,
      {
        provider: config.provider,
        model: config.model,
      },
      context.grounding,
    )

    if (
      validationResult.status === 'error' &&
      validationResult.validationRejectionReasons?.length
    ) {
      console.warn(
        `[AI] Validation rejected findings (${validationResult.validationRejectionReasons.join(', ')})`,
      )
    }

    return validationResult
  } catch (error) {
    console.error(`[AI] Provider error (${config.provider})`)
    return mapProviderError(error, config)
  }
}
