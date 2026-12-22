export interface GitHubAccount {
  id: string
  username: string
  displayName: string
  avatarInitials: string
  workspaceLabel: string
}

export interface GitHubRepository {
  id: number
  name: string
  full_name: string
  private: boolean
  html_url: string
  default_branch: string
}

export interface GitHubRepositoriesResponse {
  repositories: GitHubRepository[]
}

export interface GitHubPullRequest {
  number: number
  title: string
  state: string
  head_branch: string
  base_branch: string
  author: string
  changed_files: number
  additions: number
  deletions: number
  html_url: string
}

export interface GitHubPullRequestsResponse {
  pull_requests: GitHubPullRequest[]
}

export interface GitHubPullRequestFile {
  filename: string
  status: string
  additions: number
  deletions: number
  changes: number
  patch: string | null
  blob_url: string
}

export interface GitHubPullRequestFilesResponse {
  files: GitHubPullRequestFile[]
}

export interface ExportedSymbolInfo {
  name: string
  kind: 'default' | 'named'
}

export interface ImportReference {
  importPath: string
  resolvedPath: string | null
  importStatement?: string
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
  importStatement?: string
  defaultImport: string | null
  namedImports: string[]
  namespaceImport: string | null
  matchedExports: string[]
  isTypeOnly: boolean
  line: number
  depth?: number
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
  dependencyType?: 'direct' | 'indirect'
  depth?: number
  minDepth?: number
  maxDepth?: number
  verificationStatus: 'direct_verified' | 'indirect_verified'
  dependsOn: string[]
  dependencyPath?: string[]
  chains?: DependencyChain[]
  relationshipCount: number
  evidence?: DependencyRelationship[]
}

export interface ImpactAnalysisSummary {
  totalChangedFiles: number
  analyzedChangedTsFiles: number
  directlyDependentFilesCount: number
  indirectlyDependentFilesCount?: number
  totalImpactedFilesCount?: number
  directRelationshipsCount?: number
  indirectRelationshipsCount?: number
  maxDependencyDepth?: number
  traversalDepthLimit?: number
  totalDependencyRelationships: number
  analyzedRepositoryTsFiles: number
}

export type RiskSeverity = 'High' | 'Medium' | 'Low'
export type ConfidenceLevel = 'High' | 'Medium' | 'Low'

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

export interface AiAnalysisResult {
  status: 'completed' | 'not_configured' | 'skipped' | 'error'
  provider?: 'openai' | 'gemini'
  model?: string
  summary: string
  insufficientEvidenceNote?: string
  risks: AiRiskItem[]
  regressionTests: AiRegressionTestRecommendation[]
  errorCode?: string
  errorMessage?: string
  generatedAt?: string
}

export interface ImpactAnalysisResult {
  repository: string
  pullNumber: number
  headSha: string
  changedFiles: AnalyzedChangedFile[]
  impactedFiles: ImpactedFile[]
  directDependents?: ImpactedFile[]
  indirectDependents?: ImpactedFile[]
  changedFileDependencies?: DependencyChain[]
  dependencyRelationships: DependencyRelationship[]
  analysisSummary: ImpactAnalysisSummary
  warnings: string[]
  aiAnalysis?: AiAnalysisResult
}

export interface ApiErrorPayload {
  error?: string
  message?: string
}

export interface SafeAiSettingsSummary {
  configured: boolean
  provider: 'openai' | 'gemini' | null
  providerLabel: string | null
  model: string | null
}

export interface AppSettingsResponse {
  app: {
    name: string
    version: string
    description: string
  }
  ai: SafeAiSettingsSummary
}
