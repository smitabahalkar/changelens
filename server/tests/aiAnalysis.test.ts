import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analyzePullRequestRisksWithAi,
  buildFocusedAiContext,
  hasPrecedingBlockAbortGuard,
  parseAndValidateAiResponse,
} from '../src/services/aiAnalysis.service.js'
import { analyzeStaticImpact } from '../src/services/impactAnalysis.service.js'

test('analyzes a PR with meaningful TypeScript changes using focused context only', async () => {
  const sourceFiles = [
    {
      path: 'src/utils/pricing.ts',
      content:
        'export function calculateTotal(price: number, taxRate: number) {\n  return Math.round((price * (1 + taxRate)) * 100) / 100\n}',
    },
    {
      path: 'src/features/CartSummary.tsx',
      content:
        "import { calculateTotal } from '../utils/pricing.ts'\nexport function CartSummary() { return calculateTotal(10, 0.08) }",
    },
    {
      path: 'src/features/UnrelatedAdmin.tsx',
      content: 'export function UnrelatedAdmin() { return "secret-unrelated" }',
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 12,
    headSha: 'abc1234567',
    changedFiles: [{ filename: 'src/utils/pricing.ts', status: 'modified' }],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  let capturedBody = ''
  const mockFetch: typeof fetch = async (_input, init) => {
    capturedBody = String(init?.body ?? '')
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary:
                  'Rounding was changed in calculateTotal, which may alter displayed totals in CartSummary.',
                risks: [
                  {
                    title: 'Currency rounding precision change in calculateTotal',
                    description:
                      'Rounding to two decimals inside calculateTotal changes downstream cart totals.',
                    rationale:
                      'CartSummary passes price and taxRate directly to calculateTotal without re-rounding.',
                    affectedFiles: [
                      'src/utils/pricing.ts',
                      'src/features/CartSummary.tsx',
                    ],
                    evidence: [
                      {
                        file: 'src/features/CartSummary.tsx',
                        line: 2,
                        snippet: 'return calculateTotal(10, 0.08)',
                      },
                    ],
                    riskLevel: 'Medium',
                    confidence: 'High',
                  },
                ],
                regressionTests: [
                  {
                    title: 'Verify CartSummary total with fractional tax rates',
                    targetFiles: ['src/features/CartSummary.tsx'],
                    behaviorToTest:
                      'Render CartSummary with price 10 and taxRate 0.0825 and inspect calculated total.',
                    expectedResult:
                      'Displayed total matches rounded 10.83 without floating-point drift.',
                    relatedRiskTitle:
                      'Currency rounding precision change in calculateTotal',
                    priority: 'High',
                  },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const result = await analyzePullRequestRisksWithAi(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 12,
      pullTitle: 'Update tax rounding in pricing',
      headSha: 'abc1234567',
      diffFiles: [
        {
          filename: 'src/utils/pricing.ts',
          status: 'modified',
          additions: 1,
          deletions: 1,
          patch:
            '@@ -1,3 +1,3 @@\n- return price * (1 + taxRate)\n+ return Math.round((price * (1 + taxRate)) * 100) / 100',
        },
      ],
      impactResult,
      sourceFiles,
    },
    {
      env: { OPENAI_API_KEY: 'test-key-never-logged' },
      fetchImpl: mockFetch,
    },
  )

  assert.equal(result.status, 'completed')
  assert.equal(result.provider, 'openai')
  assert.equal(result.risks.length, 1)
  assert.equal(result.risks[0].riskLevel, 'Medium')
  assert.equal(result.risks[0].confidence, 'High')
  assert.equal(result.regressionTests.length, 1)
  assert.ok(capturedBody.includes('src/utils/pricing.ts'))
  assert.ok(capturedBody.includes('src/features/CartSummary.tsx'))
  assert.equal(capturedBody.includes('secret-unrelated'), false)
})

test('handles PR with no meaningful TypeScript behavioral changes gracefully', async () => {
  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 13,
    headSha: 'css0001',
    changedFiles: [{ filename: 'src/styles/index.css', status: 'modified' }],
    allRepositoryFilePaths: ['src/styles/index.css'],
    sourceFiles: [],
  })

  const nonTsResult = await analyzePullRequestRisksWithAi(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 13,
      pullTitle: 'Adjust padding',
      headSha: 'css0001',
      diffFiles: [
        {
          filename: 'src/styles/index.css',
          status: 'modified',
          additions: 1,
          deletions: 1,
          patch: '@@ -1 +1 @@\n- padding: 8px;\n+ padding: 10px;',
        },
      ],
      impactResult,
      sourceFiles: [],
    },
    {
      env: { OPENAI_API_KEY: 'test-key' },
    },
  )

  assert.equal(nonTsResult.status, 'skipped')
  assert.equal(nonTsResult.risks.length, 0)
  assert.equal(nonTsResult.regressionTests.length, 0)

  // Also verify completed zero-risk TS response when AI finds no behavioral risk
  const tsImpact = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 14,
    headSha: 'comment1',
    changedFiles: [{ filename: 'src/utils/noop.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/utils/noop.ts'],
    sourceFiles: [{ path: 'src/utils/noop.ts', content: '// comment\nexport const x = 1' }],
  })

  const zeroRiskResult = await analyzePullRequestRisksWithAi(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 14,
      pullTitle: 'Update comment',
      headSha: 'comment1',
      diffFiles: [
        {
          filename: 'src/utils/noop.ts',
          status: 'modified',
          additions: 1,
          deletions: 0,
          patch: '@@ -1 +1,2 @@\n+// comment\n export const x = 1',
        },
      ],
      impactResult: tsImpact,
      sourceFiles: [{ path: 'src/utils/noop.ts', content: '// comment\nexport const x = 1' }],
    },
    {
      env: { GEMINI_API_KEY: 'test-gemini-key' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary: 'Comment-only change with no behavioral risk detected.',
                        insufficientEvidenceNote: 'No runtime logic was altered.',
                        risks: [],
                        regressionTests: [],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
    },
  )

  assert.equal(zeroRiskResult.status, 'completed')
  assert.equal(zeroRiskResult.provider, 'gemini')
  assert.equal(zeroRiskResult.risks.length, 0)
  assert.ok(zeroRiskResult.insufficientEvidenceNote)
})

test('handles missing AI credentials without throwing or exposing secrets', async () => {
  const sourceFiles = [
    { path: 'src/a.ts', content: 'export const a = 1' },
  ]
  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 15,
    headSha: 'nokey01',
    changedFiles: [{ filename: 'src/a.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/a.ts'],
    sourceFiles,
  })

  const result = await analyzePullRequestRisksWithAi(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 15,
      pullTitle: 'Test change',
      headSha: 'nokey01',
      diffFiles: [
        {
          filename: 'src/a.ts',
          status: 'modified',
          additions: 1,
          deletions: 0,
          patch: '@@ -1 +1 @@\n+export const a = 1',
        },
      ],
      impactResult,
      sourceFiles,
    },
    { env: {} },
  )

  assert.equal(result.status, 'not_configured')
  assert.equal(result.errorCode, 'AI_NOT_CONFIGURED')
  assert.equal(result.risks.length, 0)
})

test('handles AI API rate limits, HTTP errors, and network failures gracefully', async () => {
  const sourceFiles = [{ path: 'src/a.ts', content: 'export const a = 1' }]
  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 16,
    headSha: 'err0001',
    changedFiles: [{ filename: 'src/a.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/a.ts'],
    sourceFiles,
  })
  const baseInput = {
    repository: 'smitabahalkar/changelens',
    pullNumber: 16,
    pullTitle: 'Error test',
    headSha: 'err0001',
    diffFiles: [
      {
        filename: 'src/a.ts',
        status: 'modified',
        additions: 1,
        deletions: 0,
        patch: '+export const a = 1',
      },
    ],
    impactResult,
    sourceFiles,
  }

  const rateLimited = await analyzePullRequestRisksWithAi(baseInput, {
    env: { OPENAI_API_KEY: 'super-secret-value' },
    fetchImpl: async () => new Response('rate limit', { status: 429 }),
  })
  assert.equal(rateLimited.status, 'error')
  assert.equal(rateLimited.errorCode, 'AI_RATE_LIMITED')
  assert.equal(rateLimited.errorMessage?.includes('super-secret-value'), false)

  const serverError = await analyzePullRequestRisksWithAi(baseInput, {
    env: { OPENAI_API_KEY: 'super-secret-value' },
    fetchImpl: async () => new Response('server error', { status: 500 }),
  })
  assert.equal(serverError.status, 'error')
  assert.equal(serverError.errorCode, 'AI_REQUEST_FAILED')

  const networkError = await analyzePullRequestRisksWithAi(baseInput, {
    env: { OPENAI_API_KEY: 'super-secret-value' },
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED')
    },
  })
  assert.equal(networkError.status, 'error')
  assert.equal(networkError.errorCode, 'AI_REQUEST_FAILED')
  assert.equal(networkError.errorMessage?.includes('super-secret-value'), false)
})

test('rejects invalid, incomplete, or ungrounded AI responses cleanly', () => {
  const knownFiles = new Set(['src/a.ts', 'src/b.tsx'])
  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  const malformed = parseAndValidateAiResponse('not valid json', knownFiles, meta)
  assert.equal(malformed.status, 'error')
  assert.equal(malformed.errorCode, 'AI_INVALID_RESPONSE')
  assert.equal(
    malformed.errorMessage,
    "AI analysis couldn't produce sufficiently supported findings. Static dependency analysis is available, but behavioral risk assessment is incomplete.",
  )

  const incomplete = parseAndValidateAiResponse(
    JSON.stringify({ summary: 'Only summary' }),
    knownFiles,
    meta,
  )
  assert.equal(incomplete.status, 'error')
  assert.equal(incomplete.errorCode, 'AI_INVALID_RESPONSE')
  assert.equal(incomplete.errorMessage, malformed.errorMessage)

  const hallucinated = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Hallucinated response',
      risks: [
        {
          title: 'Fake risk',
          description: 'Mentions nonexistent file',
          rationale: 'Invented rationale',
          affectedFiles: ['src/nonexistent/FakeFile.ts'],
          evidence: [],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [],
    }),
    knownFiles,
    meta,
  )
  assert.equal(hallucinated.status, 'error')
  assert.equal(hallucinated.errorCode, 'AI_INVALID_RESPONSE')
  assert.equal(hallucinated.errorMessage, malformed.errorMessage)
})

test('builds deduplicated focused AI context for multiple changed files with overlapping dependencies', () => {
  const sourceFiles = [
    {
      path: 'src/features/PullRequestFiles.tsx',
      content: 'export function PullRequestFiles() { return null }',
    },
    {
      path: 'src/features/NewAnalysis.tsx',
      content:
        "import { PullRequestFiles } from './PullRequestFiles.tsx'\nexport function NewAnalysis() { return <PullRequestFiles /> }",
    },
    {
      path: 'src/app/App.tsx',
      content:
        "import { NewAnalysis } from '../features/NewAnalysis.tsx'\nexport default function App() { return <NewAnalysis /> }",
    },
    {
      path: 'src/main.tsx',
      content: "import App from './app/App.tsx'\nexport const mount = App",
    },
    {
      path: 'src/features/Unrelated.tsx',
      content: 'export const unrelated = true',
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    headSha: 'pr2abc1',
    changedFiles: [
      { filename: 'src/features/PullRequestFiles.tsx', status: 'added' },
      { filename: 'src/features/NewAnalysis.tsx', status: 'modified' },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    pullTitle: 'Wire PullRequestFiles into NewAnalysis',
    headSha: 'pr2abc1',
    diffFiles: [
      {
        filename: 'src/features/PullRequestFiles.tsx',
        status: 'added',
        additions: 1,
        deletions: 0,
        patch: '+export function PullRequestFiles() { return null }',
      },
      {
        filename: 'src/features/NewAnalysis.tsx',
        status: 'modified',
        additions: 1,
        deletions: 0,
        patch: "+import { PullRequestFiles } from './PullRequestFiles.tsx'",
      },
    ],
    impactResult,
    sourceFiles,
  })

  assert.equal(context.hasAnalyzableCodeChanges, true)
  assert.deepEqual(context.includedSourcePaths, [
    'src/features/PullRequestFiles.tsx',
    'src/features/NewAnalysis.tsx',
    'src/app/App.tsx',
    'src/main.tsx',
  ])
  assert.equal(
    context.includedSourcePaths.includes('src/features/Unrelated.tsx'),
    false,
  )
  assert.ok(context.promptText.includes('src/app/App.tsx'))
  assert.ok(context.promptText.includes('src/main.tsx'))
})

test('returns explicit insufficient-evidence result when modified TS files lack diff patches', async () => {
  const sourceFiles = [
    {
      path: 'src/features/analysis/components/NewAnalysis.tsx',
      content: 'export function NewAnalysis() { return null }',
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 20,
    headSha: 'nodiff1',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  let fetchCalled = false
  const result = await analyzePullRequestRisksWithAi(
    {
      repository: 'smitabahalkar/changelens',
      pullNumber: 20,
      pullTitle: 'Large file edit with omitted patch',
      headSha: 'nodiff1',
      diffFiles: [
        {
          filename: 'src/features/analysis/components/NewAnalysis.tsx',
          status: 'modified',
          additions: 10,
          deletions: 2,
          patch: null,
        },
      ],
      impactResult,
      sourceFiles,
    },
    {
      env: { OPENAI_API_KEY: 'test-key' },
      fetchImpl: async () => {
        fetchCalled = true
        return new Response('{}', { status: 200 })
      },
    },
  )

  assert.equal(fetchCalled, false)
  assert.equal(result.status, 'skipped')
  assert.equal(result.risks.length, 0)
  assert.equal(result.regressionTests.length, 0)
  assert.ok(result.insufficientEvidenceNote)
  assert.match(result.insufficientEvidenceNote ?? '', /did not return diff patches/i)
})

test('surfaces unresolved imports separately in static facts and preserves insufficient-evidence notes', async () => {
  const sourceFiles = [
    {
      path: 'src/features/analysis/components/PullRequestFiles.tsx',
      content: 'export function PullRequestFiles() { return null }',
    },
    {
      path: 'src/features/analysis/components/NewAnalysis.tsx',
      content: [
        "import { fetchGitHubRepositories } from '../../../services/githubApi.ts'",
        "import { ImpactAnalysisResults } from './ImpactAnalysisResults.tsx'",
        "import { PullRequestFiles } from './PullRequestFiles.tsx'",
        'export function NewAnalysis() {',
        '  void fetchGitHubRepositories',
        '  return <><PullRequestFiles /><ImpactAnalysisResults /></>',
        '}',
      ].join('\n'),
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    headSha: 'ae45fb2',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const newAnalysisStatic = impactResult.changedFiles.find(
    (f) => f.filename === 'src/features/analysis/components/NewAnalysis.tsx',
  )
  assert.ok(newAnalysisStatic)
  assert.equal(
    newAnalysisStatic.imports.find(
      (i) => i.importPath === '../../../services/githubApi.ts',
    )?.resolvedPath,
    null,
  )
  assert.equal(
    newAnalysisStatic.imports.find(
      (i) => i.importPath === './ImpactAnalysisResults.tsx',
    )?.resolvedPath,
    null,
  )
  assert.equal(
    newAnalysisStatic.imports.find(
      (i) => i.importPath === './PullRequestFiles.tsx',
    )?.resolvedPath,
    'src/features/analysis/components/PullRequestFiles.tsx',
  )

  const input = {
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    pullTitle: 'Wire PullRequestFiles into NewAnalysis',
    headSha: 'ae45fb2',
    diffFiles: [
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        status: 'modified',
        additions: 3,
        deletions: 0,
        patch:
          "@@ -1,4 +1,7 @@\n+import { fetchGitHubRepositories } from '../../../services/githubApi.ts'\n+import { ImpactAnalysisResults } from './ImpactAnalysisResults.tsx'\n import { PullRequestFiles } from './PullRequestFiles.tsx'",
      },
    ],
    impactResult,
    sourceFiles,
  }

  const context = buildFocusedAiContext(input)
  assert.ok(context.promptText.includes('## Verified Static Facts (Tool-Verified)'))
  assert.ok(
    context.promptText.includes(
      '### Analyzer-Unresolved Imports (Not Verified as Application Defects)',
    ),
  )
  assert.ok(context.promptText.includes('../../../services/githubApi.ts'))
  assert.ok(context.promptText.includes('./ImpactAnalysisResults.tsx'))
  assert.ok(context.promptText.includes('L1: import { fetchGitHubRepositories }'))
  assert.ok(
    context.includedSourcePaths.includes(
      'src/features/analysis/components/PullRequestFiles.tsx',
    ),
  )

  const result = await analyzePullRequestRisksWithAi(input, {
    env: { OPENAI_API_KEY: 'test-key' },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary:
                    'NewAnalysis.tsx references modules that are missing at the PR head commit.',
                  risks: [],
                  regressionTests: [],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
  })

  assert.equal(result.status, 'completed')
  assert.equal(result.risks.length, 0)
  assert.match(
    result.insufficientEvidenceNote ?? '',
    /relative import\(s\) were not found at the PR head commit/i,
  )
})

test('rejects AI responses with unsupported claims, missing line refs, hallucinated snippets, or generic tests', () => {
  const sourceContent = [
    'export function calculateTotal(price: number, taxRate: number) {',
    '  return Math.round(price * (1 + taxRate) * 100) / 100',
    '}',
  ].join('\n')

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 21,
    headSha: 'unsup1',
    changedFiles: [{ filename: 'src/utils/pricing.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/utils/pricing.ts'],
    sourceFiles: [{ path: 'src/utils/pricing.ts', content: sourceContent }],
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 21,
    pullTitle: 'Update pricing rounding',
    headSha: 'unsup1',
    diffFiles: [
      {
        filename: 'src/utils/pricing.ts',
        status: 'modified',
        additions: 1,
        deletions: 1,
        patch:
          '@@ -1,3 +1,3 @@\n export function calculateTotal(price: number, taxRate: number) {\n-  return price * (1 + taxRate)\n+  return Math.round(price * (1 + taxRate) * 100) / 100\n }',
      },
    ],
    impactResult,
    sourceFiles: [{ path: 'src/utils/pricing.ts', content: sourceContent }],
  })

  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }
  const validTest = {
    title: 'Check calculateTotal rounding at fractional tax rate',
    targetFiles: ['src/utils/pricing.ts'],
    behaviorToTest:
      'Call calculateTotal(10, 0.0825) and inspect the returned numeric amount.',
    expectedResult: 'Returns 10.83 rounded to two decimal places.',
    relatedRiskTitle: 'Rounding change affects caller totals',
    priority: 'Medium',
  }

  // 1. Risk with empty evidence is rejected
  const missingEvidence = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Summary',
      risks: [
        {
          title: 'Rounding change affects caller totals',
          description: 'May alter calculated total amounts.',
          rationale: 'Changed rounding formula in calculateTotal.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [validTest],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(missingEvidence.status, 'error')
  assert.equal(missingEvidence.errorCode, 'AI_INVALID_RESPONSE')

  // 2. Risk whose evidence omits line number is rejected
  const missingLineRef = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Summary',
      risks: [
        {
          title: 'Rounding change affects caller totals',
          description: 'May alter calculated total amounts.',
          rationale: 'Changed rounding formula in calculateTotal.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [
            {
              file: 'src/utils/pricing.ts',
              snippet: 'return Math.round(price * (1 + taxRate) * 100) / 100',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [validTest],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(missingLineRef.status, 'error')
  assert.equal(missingLineRef.errorCode, 'AI_INVALID_RESPONSE')

  // 3. Risk citing hallucinated code snippet in an existing file is rejected
  const fabricatedSnippet = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Summary',
      risks: [
        {
          title: 'Rounding change affects caller totals',
          description: 'May alter calculated total amounts.',
          rationale: 'Changed rounding formula in calculateTotal.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [
            {
              file: 'src/utils/pricing.ts',
              line: 2,
              snippet: 'applyNonExistentDiscountCoupon(price)',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [validTest],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(fabricatedSnippet.status, 'error')
  assert.equal(fabricatedSnippet.errorCode, 'AI_INVALID_RESPONSE')

  // 4. Risk paired only with generic regression recommendation is rejected
  const genericTestOnly = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Summary',
      risks: [
        {
          title: 'Rounding change affects caller totals',
          description: 'May alter calculated total amounts.',
          rationale: 'Changed rounding formula in calculateTotal.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [
            {
              file: 'src/utils/pricing.ts',
              line: 2,
              snippet: 'return Math.round(price * (1 + taxRate) * 100) / 100',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Test the application',
          targetFiles: ['src/utils/pricing.ts'],
          behaviorToTest: 'Test the application',
          expectedResult: 'Verify it works',
          relatedRiskTitle: 'Rounding change affects caller totals',
          priority: 'Low',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(genericTestOnly.status, 'error')
  assert.equal(genericTestOnly.errorCode, 'AI_INVALID_RESPONSE')

  // 5. Valid risk survives while duplicate/generic extra tests are stripped
  const mixed = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Rounding precision change in calculateTotal.',
      risks: [
        {
          title: 'Rounding change affects caller totals',
          description: 'Rounding at helper level changes total calculations.',
          rationale: 'calculateTotal now rounds to two decimals directly.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [
            {
              file: 'src/utils/pricing.ts',
              line: 2,
              snippet: 'return Math.round(price * (1 + taxRate) * 100) / 100',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'High',
        },
      ],
      regressionTests: [
        validTest,
        validTest,
        {
          title: 'Verify everything works',
          targetFiles: ['src/utils/pricing.ts'],
          behaviorToTest: 'Check that it works',
          expectedResult: 'No regressions',
          priority: 'Low',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(mixed.status, 'completed')
  assert.equal(mixed.risks.length, 1)
  assert.equal(mixed.regressionTests.length, 1)
  assert.equal(mixed.regressionTests[0].title, validTest.title)
})

test('includes line-numbered focused excerpts for large changed files past the head prefix', () => {
  const paddedLines = Array.from({ length: 190 }, (_, idx) =>
    idx === 0
      ? "import { helper } from './helper.ts'"
      : `const fillerLine${idx + 1} = 'padding content for large file context test ${idx + 1}'`,
  )
  paddedLines[175] = 'export function handleCriticalSubmit() { return helper() }'

  const largeFile = {
    path: 'src/features/LargeComponent.tsx',
    content: paddedLines.join('\n'),
  }
  const helperFile = {
    path: 'src/features/helper.ts',
    content: 'export function helper() { return true }',
  }

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 22,
    headSha: 'large1',
    changedFiles: [
      { filename: 'src/features/LargeComponent.tsx', status: 'modified' },
    ],
    allRepositoryFilePaths: [largeFile.path, helperFile.path],
    sourceFiles: [largeFile, helperFile],
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 22,
    pullTitle: 'Edit line 176 in large file',
    headSha: 'large1',
    diffFiles: [
      {
        filename: 'src/features/LargeComponent.tsx',
        status: 'modified',
        additions: 1,
        deletions: 1,
        patch:
          '@@ -175,3 +175,3 @@\n-export function handleCriticalSubmit() { return false }\n+export function handleCriticalSubmit() { return helper() }',
      },
    ],
    impactResult,
    sourceFiles: [largeFile, helperFile],
  })

  assert.ok(context.promptText.includes("L1: import { helper } from './helper.ts'"))
  assert.ok(
    context.promptText.includes(
      'L176: export function handleCriticalSubmit() { return helper() }',
    ),
  )
  assert.ok(context.includedSourcePaths.includes('src/features/helper.ts'))
})

test('rejects generic React-state/async boilerplate risks and spurious broken-import claims for unresolved analyzer imports', () => {
  const sourceFiles = [
    {
      path: 'src/features/analysis/components/NewAnalysis.tsx',
      content: [
        "import { useState } from 'react'",
        "import { fetchRepositories } from '../../../services/githubApi.ts'",
        'export function NewAnalysis() {',
        '  const [loading, setLoading] = useState(false)',
        '  const [error, setError] = useState<string | null>(null)',
        '  return null',
        '}',
      ].join('\n'),
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 23,
    headSha: 'gen123',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 23,
    pullTitle: 'Manage loading and error state',
    headSha: 'gen123',
    diffFiles: [
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        status: 'modified',
        additions: 2,
        deletions: 0,
        patch:
          '@@ -1,6 +1,7 @@\n+  const [loading, setLoading] = useState(false)\n+  const [error, setError] = useState<string | null>(null)',
      },
    ],
    impactResult,
    sourceFiles,
  })

  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  // 1. Generic React state boilerplate claim without concrete failure scenario
  const genericStateRisk = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'State hooks added.',
      risks: [
        {
          title: 'Multiple React state variables may cause inconsistent UI',
          description:
            'Multiple React state variables may cause inconsistent UI state across renders.',
          rationale:
            'Managing loading and error separately could become inconsistent.',
          affectedFiles: ['src/features/analysis/components/NewAnalysis.tsx'],
          evidence: [
            {
              file: 'src/features/analysis/components/NewAnalysis.tsx',
              line: 4,
              snippet: 'const [loading, setLoading] = useState(false)',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Verify loading and error transition on failed repository fetch',
          targetFiles: ['src/features/analysis/components/NewAnalysis.tsx'],
          behaviorToTest:
            'Trigger repository fetch while backend responds HTTP 500 and observe loading/error state.',
          expectedResult:
            'Loading indicator clears and HTTP 500 error message renders.',
          relatedRiskTitle:
            'Multiple React state variables may cause inconsistent UI',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(genericStateRisk.status, 'error')
  assert.equal(genericStateRisk.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    genericStateRisk.validationRejectionReasons?.includes('generic_risk'),
  )

  // 2. Spurious "broken import" defect based solely on an analyzer-unresolved import
  const spuriousBrokenImport = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Unresolved import check.',
      risks: [
        {
          title: 'Broken import ../../../services/githubApi.ts causes build failure',
          description:
            'Importing ../../../services/githubApi.ts fails to resolve because the target file is missing from the repository.',
          rationale:
            'The target file ../../../services/githubApi.ts was not found at the PR head commit, which breaks module loading.',
          affectedFiles: ['src/features/analysis/components/NewAnalysis.tsx'],
          evidence: [
            {
              file: 'src/features/analysis/components/NewAnalysis.tsx',
              line: 2,
              snippet:
                "import { fetchRepositories } from '../../../services/githubApi.ts'",
            },
          ],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [
        {
          title: 'Verify repository fetch resolves from githubApi service',
          targetFiles: ['src/features/analysis/components/NewAnalysis.tsx'],
          behaviorToTest:
            'Load NewAnalysis when GitHub is connected and trigger repository listing request.',
          expectedResult:
            'Repositories load successfully without module resolution errors.',
          relatedRiskTitle:
            'Broken import ../../../services/githubApi.ts causes build failure',
          priority: 'High',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(spuriousBrokenImport.status, 'error')
  assert.equal(spuriousBrokenImport.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    spuriousBrokenImport.validationRejectionReasons?.includes(
      'unresolved_import_claim',
    ),
  )
})

test('calibrates severity and confidence based on evidence strength and rejects generic or unlinked regression tests', () => {
  const sourceFiles = [
    {
      path: 'src/features/Selector.tsx',
      content: [
        "import { fetchItems } from './api.ts'",
        'export async function loadForRepo(repo: string, applyItems: (v: string[]) => void) {',
        '  const items = await fetchItems(repo)',
        '  applyItems(items)',
        '}',
      ].join('\n'),
    },
    {
      path: 'src/features/api.ts',
      content: 'export async function fetchItems(repo: string) { return [repo] }',
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 24,
    headSha: 'sev123',
    changedFiles: [{ filename: 'src/features/Selector.tsx', status: 'modified' }],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 24,
    pullTitle: 'Update repo fetch flow',
    headSha: 'sev123',
    diffFiles: [
      {
        filename: 'src/features/Selector.tsx',
        status: 'modified',
        additions: 2,
        deletions: 0,
        patch:
          '@@ -2,4 +2,5 @@\n export async function loadForRepo(repo: string, applyItems: (v: string[]) => void) {\n   const items = await fetchItems(repo)\n   applyItems(items)\n }',
      },
    ],
    impactResult,
    sourceFiles,
  })

  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  // 1. Import-only evidence cannot retain High riskLevel or High confidence
  const calibratedWeak = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Minor contract review.',
      risks: [
        {
          title: 'Import contract drift between Selector and api helper',
          description:
            'Selector consumes fetchItems from api.ts and could misbehave if response shape diverges.',
          rationale:
            'Because Selector delegates directly to fetchItems, response shape changes impact applyItems.',
          affectedFiles: ['src/features/Selector.tsx'],
          evidence: [
            {
              file: 'src/features/Selector.tsx',
              line: 1,
              snippet: "import { fetchItems } from './api.ts'",
            },
          ],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [
        {
          title: 'Verify loadForRepo passes fetchItems array to applyItems',
          targetFiles: ['src/features/Selector.tsx'],
          behaviorToTest:
            'Call loadForRepo with repo "owner/demo" when fetchItems resolves ["a"].',
          expectedResult: 'applyItems is invoked with ["a"].',
          relatedRiskTitle:
            'Import contract drift between Selector and api helper',
          priority: 'High',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(calibratedWeak.status, 'completed')
  assert.equal(calibratedWeak.risks.length, 1)
  assert.equal(calibratedWeak.risks[0].riskLevel, 'Low')
  assert.equal(calibratedWeak.risks[0].confidence, 'Low')

  // 2. Concrete diff runtime evidence preserves High severity & High confidence
  const calibratedStrong = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Potential race condition on rapid repository switch.',
      risks: [
        {
          title: 'Stale async fetchItems response overwrites newer repository selection',
          description:
            'If a user switches repositories before an earlier fetchItems request settles, the slower response calls applyItems with outdated results.',
          rationale:
            'loadForRepo awaits fetchItems(repo) and calls applyItems(items) unconditionally without request cancellation or sequence checking.',
          affectedFiles: ['src/features/Selector.tsx'],
          evidence: [
            {
              file: 'src/features/Selector.tsx',
              line: 3,
              snippet:
                'const items = await fetchItems(repo)\n  applyItems(items)',
            },
          ],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [
        {
          title: 'Verify slower initial repo fetch does not overwrite second selection',
          targetFiles: ['src/features/Selector.tsx'],
          behaviorToTest:
            'Invoke loadForRepo("repo-a") with a 200ms delayed response, then invoke loadForRepo("repo-b") resolving in 10ms.',
          expectedResult:
            'Final applyItems call retains results for "repo-b" instead of reverting to "repo-a".',
          relatedRiskTitle:
            'Stale async fetchItems response overwrites newer repository selection',
          priority: 'High',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(calibratedStrong.status, 'completed')
  assert.equal(calibratedStrong.risks.length, 1)
  assert.equal(calibratedStrong.risks[0].riskLevel, 'High')
  assert.equal(calibratedStrong.risks[0].confidence, 'High')

  // 3. Rejects generic phrase test or test lacking relatedRiskTitle
  const genericAndUnlinked = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Potential race condition.',
      risks: [
        {
          title: 'Stale async fetchItems response overwrites newer repository selection',
          description:
            'If a user switches repositories before an earlier fetchItems request settles, the slower response calls applyItems with outdated results.',
          rationale:
            'loadForRepo awaits fetchItems(repo) and calls applyItems(items) unconditionally without sequence guards.',
          affectedFiles: ['src/features/Selector.tsx'],
          evidence: [
            {
              file: 'src/features/Selector.tsx',
              line: 3,
              snippet: 'const items = await fetchItems(repo)',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Verify that Selector renders correctly',
          targetFiles: ['src/features/Selector.tsx'],
          behaviorToTest: 'Verify that Selector renders correctly.',
          expectedResult: 'Verify it works as expected.',
          relatedRiskTitle:
            'Stale async fetchItems response overwrites newer repository selection',
          priority: 'Medium',
        },
        {
          title: 'Call loadForRepo with empty repository list response',
          targetFiles: ['src/features/Selector.tsx'],
          behaviorToTest:
            'Call loadForRepo("repo-empty") when fetchItems resolves an empty array.',
          expectedResult: 'applyItems receives [] without throwing an error.',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(genericAndUnlinked.status, 'error')
  assert.equal(genericAndUnlinked.errorCode, 'AI_INVALID_RESPONSE')

  // 4. Empty valid response defaults insufficientEvidenceNote to canonical phrase
  const insufficient = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'No significant behavioral risk identified from the available evidence.',
      risks: [],
      regressionTests: [],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(insufficient.status, 'completed')
  assert.equal(
    insufficient.insufficientEvidenceNote,
    'No significant behavioral risk identified from the available evidence.',
  )
})

test('prioritizes changed files and distributes source windows across early, middle, and JSX regions', () => {
  const bigLines: string[] = [
    "import { useState } from 'react'",
    "import type { PRItem } from '../types/contracts.ts'",
    "import { ChildWidget } from './ChildWidget.tsx'",
    "import { MOCK_DATA } from '../services/mockData.ts'",
  ]
  for (let i = 5; i <= 260; i++) {
    if (i === 95) {
      bigLines.push('const handleSelection = (item: PRItem) => { return item.number }')
    } else if (i === 220) {
      bigLines.push('return (')
    } else if (i === 221) {
      bigLines.push('  <ChildWidget onSelect={handleSelection} mockSeed={MOCK_DATA.length} />')
    } else if (i === 222) {
      bigLines.push(')')
    } else {
      bigLines.push(`const paddedStatement_${i} = 'long filler text to force window distribution across sections ${i}'`)
    }
  }

  const bigChangedFile = {
    path: 'src/features/MainView.tsx',
    content: bigLines.join('\n'),
  }
  const contractsFile = {
    path: 'src/types/contracts.ts',
    content: 'export interface PRItem { number: number; head_branch: string }',
  }
  const childWidgetFile = {
    path: 'src/features/ChildWidget.tsx',
    content: 'export function ChildWidget() { return null }',
  }
  const mockDataFile = {
    path: 'src/services/mockData.ts',
    content: 'export const MOCK_DATA = [1, 2, 3]',
  }
  const appConsumerFile = {
    path: 'src/App.tsx',
    content:
      "import { MainView } from './features/MainView.tsx'\nexport default function App() { return <MainView /> }",
  }

  const sourceFiles = [
    bigChangedFile,
    contractsFile,
    childWidgetFile,
    mockDataFile,
    appConsumerFile,
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 30,
    headSha: 'dist1',
    changedFiles: [
      { filename: 'src/features/MainView.tsx', status: 'modified' },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 30,
    pullTitle: 'Distribute source windows',
    headSha: 'dist1',
    diffFiles: [
      {
        filename: 'src/features/MainView.tsx',
        status: 'modified',
        additions: 4,
        deletions: 1,
        patch:
          '@@ -2,4 +2,5 @@\n+import type { PRItem } from "../types/contracts.ts"\n@@ -94,3 +94,3 @@\n+const handleSelection = (item: PRItem) => { return item.number }\n@@ -219,4 +219,4 @@\n+  <ChildWidget onSelect={handleSelection} mockSeed={MOCK_DATA.length} />',
      },
    ],
    impactResult,
    sourceFiles,
  })

  assert.ok(context.promptText.includes('L1: import { useState }'))
  assert.ok(
    context.promptText.includes(
      'L95: const handleSelection = (item: PRItem) => { return item.number }',
    ),
  )
  assert.ok(
    context.promptText.includes(
      'L221:   <ChildWidget onSelect={handleSelection} mockSeed={MOCK_DATA.length} />',
    ),
  )
  // Changed file and direct dependent appear ahead of supporting types & mock files
  assert.equal(context.includedSourcePaths[0], 'src/features/MainView.tsx')
  assert.equal(context.includedSourcePaths[1], 'src/App.tsx')
  assert.ok(
    context.includedSourcePaths.indexOf('src/types/contracts.ts') <
      context.includedSourcePaths.indexOf('src/services/mockData.ts'),
  )
})

test('normalizes L<line>: and diff +/- prefixes in evidence while still rejecting fabricated snippets', () => {
  const sourceContent = [
    'export function calculateTotal(price: number, taxRate: number) {',
    '  return Math.round(price * (1 + taxRate) * 100) / 100',
    '}',
  ].join('\n')

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 31,
    headSha: 'norm1',
    changedFiles: [{ filename: 'src/utils/pricing.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/utils/pricing.ts'],
    sourceFiles: [{ path: 'src/utils/pricing.ts', content: sourceContent }],
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 31,
    pullTitle: 'Update pricing rounding',
    headSha: 'norm1',
    diffFiles: [
      {
        filename: 'src/utils/pricing.ts',
        status: 'modified',
        additions: 1,
        deletions: 1,
        patch:
          '@@ -1,3 +1,3 @@\n export function calculateTotal(price: number, taxRate: number) {\n-  return price * (1 + taxRate)\n+  return Math.round(price * (1 + taxRate) * 100) / 100\n }',
      },
    ],
    impactResult,
    sourceFiles: [{ path: 'src/utils/pricing.ts', content: sourceContent }],
  })

  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }
  const testCase = {
    title: 'Verify calculateTotal fractional tax rounding',
    targetFiles: ['src/utils/pricing.ts'],
    behaviorToTest:
      'Call calculateTotal(10, 0.0825) and inspect rounded output.',
    expectedResult: 'Returns 10.83 rounded to two decimals.',
    relatedRiskTitle: 'Rounding change alters caller totals',
    priority: 'Medium',
  }

  // Valid snippet copied with `L2:` and `+` prefixes passes and strips prompt prefixes
  const withPrefixes = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Tax rounding altered.',
      risks: [
        {
          title: 'Rounding change alters caller totals',
          description:
            'Rounding inside calculateTotal alters callers expecting unrounded precision.',
          rationale:
            'Line 2 now wraps multiplication in Math.round rather than returning raw decimals.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [
            {
              file: 'src/utils/pricing.ts',
              line: 2,
              snippet: 'L2: +  return Math.round(price * (1 + taxRate) * 100) / 100',
            },
            {
              file: 'src/utils/pricing.ts',
              line: 2,
              snippet: '-  return price * (1 + taxRate)',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'High',
        },
      ],
      regressionTests: [testCase],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(withPrefixes.status, 'completed')
  assert.equal(withPrefixes.risks.length, 1)
  assert.equal(
    withPrefixes.risks[0].evidence[0].snippet,
    'return Math.round(price * (1 + taxRate) * 100) / 100',
  )

  // Fabricated snippet even with valid `L2:` prefix is still rejected with `ungrounded_snippet`
  const fabricatedWithPrefix = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Invented discount issue.',
      risks: [
        {
          title: 'Rounding change alters caller totals',
          description:
            'Rounding inside calculateTotal alters callers expecting unrounded precision.',
          rationale:
            'Uses nonExistentHelper instead of rounding multiplication directly.',
          affectedFiles: ['src/utils/pricing.ts'],
          evidence: [
            {
              file: 'src/utils/pricing.ts',
              line: 2,
              snippet: 'L2: +  return nonExistentHelper(price, taxRate)',
            },
          ],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [testCase],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(fabricatedWithPrefix.status, 'error')
  assert.equal(fabricatedWithPrefix.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    fabricatedWithPrefix.validationRejectionReasons?.includes('ungrounded_snippet'),
  )
})

test('supports validated fallback test matching without accepting generic or unrelated overlapping-file tests', () => {
  const sourceFiles = [
    {
      path: 'src/features/PullRequestSelect.tsx',
      content: [
        'export interface PullRequestItem { sourceBranch: string; changedFiles: number }',
        'export function PullRequestSelect({ pullRequests }: { pullRequests: PullRequestItem[] }) {',
        '  return pullRequests.map((p) => p.sourceBranch).join(",")',
        '}',
      ].join('\n'),
    },
    {
      path: 'src/features/NewAnalysis.tsx',
      content: [
        "import { PullRequestSelect } from './PullRequestSelect.tsx'",
        'export function NewAnalysis({ prs }: { prs: Array<{ head_branch: string }> }) {',
        '  return <PullRequestSelect pullRequests={prs as never} />',
        '}',
      ].join('\n'),
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 32,
    headSha: 'match1',
    changedFiles: [
      { filename: 'src/features/NewAnalysis.tsx', status: 'modified' },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 32,
    pullTitle: 'Wire PullRequestSelect props',
    headSha: 'match1',
    diffFiles: [
      {
        filename: 'src/features/NewAnalysis.tsx',
        status: 'modified',
        additions: 1,
        deletions: 0,
        patch:
          '@@ -2,3 +2,4 @@\n+  return <PullRequestSelect pullRequests={prs as never} />',
      },
    ],
    impactResult,
    sourceFiles,
  })

  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }
  const riskPayload = {
    title: 'Prop mismatch between NewAnalysis and PullRequestSelect',
    description:
      'NewAnalysis passes head_branch objects to PullRequestSelect while PullRequestSelect reads sourceBranch on PullRequestItem.',
    rationale:
      'At runtime PullRequestSelect reads p.sourceBranch which is undefined on head_branch objects passed by NewAnalysis.',
    affectedFiles: [
      'src/features/NewAnalysis.tsx',
      'src/features/PullRequestSelect.tsx',
    ],
    evidence: [
      {
        file: 'src/features/NewAnalysis.tsx',
        line: 3,
        snippet: 'return <PullRequestSelect pullRequests={prs as never} />',
      },
      {
        file: 'src/features/PullRequestSelect.tsx',
        line: 3,
        snippet: 'return pullRequests.map((p) => p.sourceBranch).join(",")',
      },
    ],
    riskLevel: 'High',
    confidence: 'High',
  }

  // Positive: omitted relatedRiskTitle, overlapping targetFiles, and behaviorToTest directly tests the risk
  const acceptedFallback = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'PullRequestSelect expects sourceBranch instead of head_branch.',
      risks: [riskPayload],
      regressionTests: [
        {
          title: 'Render PullRequestSelect with head_branch items from NewAnalysis',
          targetFiles: ['src/features/PullRequestSelect.tsx'],
          behaviorToTest:
            'Pass head_branch PR items from NewAnalysis into PullRequestSelect and inspect rendered sourceBranch text.',
          expectedResult:
            'Branch names render visibly rather than undefined or empty strings.',
          priority: 'High',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(acceptedFallback.status, 'completed')
  assert.equal(acceptedFallback.risks.length, 1)

  // Negative 1: unrelated non-generic test on overlapping file is rejected (`missing_matching_test`)
  const rejectedUnrelated = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'PullRequestSelect prop mismatch.',
      risks: [riskPayload],
      regressionTests: [
        {
          title: 'Check empty search input placeholder styling',
          targetFiles: ['src/features/PullRequestSelect.tsx'],
          behaviorToTest:
            'Focus the search input box inside the dropdown and type whitespace characters.',
          expectedResult: 'Dropdown border highlight remains visible.',
          priority: 'Low',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(rejectedUnrelated.status, 'error')
  assert.equal(rejectedUnrelated.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    rejectedUnrelated.validationRejectionReasons?.includes('missing_matching_test'),
  )

  // Negative 2: generic test on overlapping file is rejected (`generic_test` + `missing_matching_test`)
  const rejectedGenericOverlap = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'PullRequestSelect prop mismatch.',
      risks: [riskPayload],
      regressionTests: [
        {
          title: 'Verify PullRequestSelect works properly',
          targetFiles: ['src/features/PullRequestSelect.tsx'],
          behaviorToTest: 'Verify that PullRequestSelect renders correctly.',
          expectedResult: 'Everything works as expected.',
          priority: 'Low',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(rejectedGenericOverlap.status, 'error')
  assert.ok(
    rejectedGenericOverlap.validationRejectionReasons?.includes('generic_test'),
  )
  assert.ok(
    rejectedGenericOverlap.validationRejectionReasons?.includes('missing_matching_test'),
  )
})

test('prioritizes service/util/hook guard helpers ahead of sibling UI and keeps cleanup/catch lines visible', () => {
  const bigLines: string[] = [
    "import { useEffect, useState } from 'react'",
    "import { SiblingPanel } from './SiblingPanel.tsx'",
    "import { MOCK_ITEMS } from '../services/mockItems.ts'",
    "import { executeAbortableRequest } from '../services/asyncRequest.ts'",
    "import { parseRepo } from '../utils/parseRepo.ts'",
    "import { useSelection } from '../hooks/useSelection.ts'",
    "import type { RepoItem } from '../types/contracts.ts'",
  ]
  for (let i = 8; i <= 220; i++) {
    if (i === 90) {
      bigLines.push('  useEffect(() => {')
    } else if (i === 91) {
      bigLines.push('    const controller = new AbortController()')
    } else if (i === 92) {
      bigLines.push('    void executeAbortableRequest({')
    } else if (i === 93) {
      bigLines.push('      signal: controller.signal,')
    } else if (i === 104) {
      bigLines.push('    .catch((err) => { if (controller.signal.aborted) return; setError(String(err)) })')
    } else if (i === 112) {
      bigLines.push('    return () => {')
    } else if (i === 113) {
      bigLines.push('      controller.abort()')
    } else if (i === 114) {
      bigLines.push('    }')
    } else if (i === 115) {
      bigLines.push('  }, [selected])')
    } else if (i === 200) {
      bigLines.push('  return <SiblingPanel items={MOCK_ITEMS} repo={parseRepo(useSelection())} />')
    } else {
      bigLines.push(`  const filler_${i} = 'padded line to exercise multi-region context windowing ${i}'`)
    }
  }

  const sourceFiles = [
    { path: 'src/features/DataView.tsx', content: bigLines.join('\n') },
    { path: 'src/features/SiblingPanel.tsx', content: 'export function SiblingPanel() { return null }' },
    { path: 'src/services/mockItems.ts', content: 'export const MOCK_ITEMS = []' },
    {
      path: 'src/services/asyncRequest.ts',
      content:
        'export function isAbortedRequest(signal: AbortSignal, err: unknown) { return signal.aborted || (err instanceof DOMException && err.name === "AbortError") }\nexport async function executeAbortableRequest() {}',
    },
    { path: 'src/utils/parseRepo.ts', content: 'export function parseRepo(v: string) { return v }' },
    { path: 'src/hooks/useSelection.ts', content: 'export function useSelection() { return "a/b" }' },
    { path: 'src/types/contracts.ts', content: 'export interface RepoItem { id: number }' },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 40,
    headSha: 'guard1',
    changedFiles: [{ filename: 'src/features/DataView.tsx', status: 'modified' }],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 40,
    pullTitle: 'Add abortable fetch cleanup',
    headSha: 'guard1',
    diffFiles: [
      {
        filename: 'src/features/DataView.tsx',
        status: 'modified',
        additions: 6,
        deletions: 0,
        patch:
          '@@ -90,5 +90,5 @@\n+  useEffect(() => {\n+    const controller = new AbortController()\n+    void executeAbortableRequest({',
      },
    ],
    impactResult,
    sourceFiles,
  })

  // Service, util, hook, and type helpers appear before SiblingPanel and mockItems
  const siblingIdx = context.includedSourcePaths.indexOf('src/features/SiblingPanel.tsx')
  const mockIdx = context.includedSourcePaths.indexOf('src/services/mockItems.ts')
  assert.ok(siblingIdx > 0)
  assert.ok(mockIdx > siblingIdx)
  assert.ok(
    context.includedSourcePaths.indexOf('src/services/asyncRequest.ts') < siblingIdx,
  )
  assert.ok(
    context.includedSourcePaths.indexOf('src/utils/parseRepo.ts') < siblingIdx,
  )
  assert.ok(
    context.includedSourcePaths.indexOf('src/hooks/useSelection.ts') < siblingIdx,
  )
  assert.ok(
    context.includedSourcePaths.indexOf('src/types/contracts.ts') < siblingIdx,
  )

  // Fetch call, catch guard, and cleanup return () => controller.abort() all stay visible
  assert.ok(context.promptText.includes('L90:   useEffect(() => {'))
  assert.ok(context.promptText.includes('L104:     .catch((err) => { if (controller.signal.aborted) return;'))
  assert.ok(context.promptText.includes('L113:       controller.abort()'))
})

test('rejects stale-response claims that ignore existing cancellation safeguards while accepting genuine bypass risks', () => {
  const sourceContent = [
    "import { useEffect, useState } from 'react'",
    'export function RepoView({ repo }: { repo: string }) {',
    '  const [items, setItems] = useState<string[]>([])',
    '  const [error, setError] = useState<string | null>(null)',
    '  useEffect(() => {',
    '    const controller = new AbortController()',
    '    fetch("/api/" + repo, { signal: controller.signal })',
    '      .then((res) => res.json())',
    '      .then((data) => { if (controller.signal.aborted) return; setItems(data) })',
    '      .catch((err) => {',
    '        if (err instanceof DOMException && err.name === "AbortError") return',
    '        setError(String(err))',
    '      })',
    '    return () => { controller.abort() }',
    '  }, [repo])',
    '  return { items, error }',
    '}',
  ].join('\n')

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 41,
    headSha: 'guard2',
    changedFiles: [{ filename: 'src/features/RepoView.tsx', status: 'modified' }],
    allRepositoryFilePaths: ['src/features/RepoView.tsx'],
    sourceFiles: [{ path: 'src/features/RepoView.tsx', content: sourceContent }],
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 41,
    pullTitle: 'Fetch repository items on selection',
    headSha: 'guard2',
    diffFiles: [
      {
        filename: 'src/features/RepoView.tsx',
        status: 'modified',
        additions: 10,
        deletions: 0,
        patch:
          '@@ -5,11 +5,11 @@\n+    const controller = new AbortController()\n+    fetch("/api/" + repo, { signal: controller.signal })\n+      .catch((err) => {\n+        if (err instanceof DOMException && err.name === "AbortError") return\n+        setError(String(err))\n+      })',
      },
    ],
    impactResult,
    sourceFiles: [{ path: 'src/features/RepoView.tsx', content: sourceContent }],
  })

  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  // 1. Stale-response claim that ignores AbortController completely -> rejected (`ignored_existing_safeguard`)
  const ignoredSafeguard = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Potential race condition in data fetching.',
      risks: [
        {
          title: 'Potential Race Condition in Data Fetching',
          description:
            'Rapidly switching repositories can cause stale repository data to overwrite the UI.',
          rationale:
            'Because fetch is asynchronous, an earlier request can resolve after a newer selection and call setItems with outdated results.',
          affectedFiles: ['src/features/RepoView.tsx'],
          evidence: [
            {
              file: 'src/features/RepoView.tsx',
              line: 7,
              snippet: 'fetch("/api/" + repo, { signal: controller.signal })',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Switch repositories rapidly while fetch is pending',
          targetFiles: ['src/features/RepoView.tsx'],
          behaviorToTest:
            'Select repo-a with a delayed response then immediately select repo-b and inspect rendered items.',
          expectedResult: 'Only items for repo-b appear in state.',
          relatedRiskTitle: 'Potential Race Condition in Data Fetching',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(ignoredSafeguard.status, 'error')
  assert.equal(ignoredSafeguard.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    ignoredSafeguard.validationRejectionReasons?.includes(
      'ignored_existing_safeguard',
    ),
  )

  // 2. Superficial keyword mention ("AbortController") without explaining any bypass -> also rejected
  const keywordOnly = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Potential race condition.',
      risks: [
        {
          title: 'Potential Race Condition in Data Fetching',
          description:
            'Rapidly switching repositories can cause stale repository data to overwrite the UI.',
          rationale:
            'Even though AbortController is used in useEffect, asynchronous fetches can still race and show stale results.',
          affectedFiles: ['src/features/RepoView.tsx'],
          evidence: [
            {
              file: 'src/features/RepoView.tsx',
              line: 6,
              snippet: 'const controller = new AbortController()',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Switch repositories rapidly while fetch is pending',
          targetFiles: ['src/features/RepoView.tsx'],
          behaviorToTest:
            'Select repo-a with a delayed response then immediately select repo-b and inspect rendered items.',
          expectedResult: 'Only items for repo-b appear in state.',
          relatedRiskTitle: 'Potential Race Condition in Data Fetching',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(keywordOnly.status, 'error')
  assert.ok(
    keywordOnly.validationRejectionReasons?.includes('ignored_existing_safeguard'),
  )

  // 3. Genuine unguarded catch-path bypass despite AbortController being present -> ACCEPTED
  const genuineBypass = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Aborted non-AbortError rejection can overwrite newer selection error state.',
      risks: [
        {
          title: 'Stale error state update when aborted fetch rejects with non-AbortError',
          description:
            'If an aborted repository request rejects with a non-AbortError after switching repos, the catch block overwrites error state for the new selection.',
          rationale:
            'Although useEffect cleanup calls controller.abort(), the catch handler at line 11 only ignores AbortError and does not check controller.signal.aborted, so a non-AbortError rejection bypasses the guard and calls setError.',
          affectedFiles: ['src/features/RepoView.tsx'],
          evidence: [
            {
              file: 'src/features/RepoView.tsx',
              line: 11,
              snippet:
                'if (err instanceof DOMException && err.name === "AbortError") return',
            },
            {
              file: 'src/features/RepoView.tsx',
              line: 12,
              snippet: 'setError(String(err))',
            },
          ],
          riskLevel: 'Low',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Verify aborted non-AbortError rejection does not set error for newer repo',
          targetFiles: ['src/features/RepoView.tsx'],
          behaviorToTest:
            'Start fetch for repo-a that rejects with HTTP 500 error after switching to repo-b triggers controller.abort().',
          expectedResult:
            'Error state remains null for repo-b instead of displaying repo-a failure.',
          relatedRiskTitle:
            'Stale error state update when aborted fetch rejects with non-AbortError',
          priority: 'Low',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(genuineBypass.status, 'completed')
  assert.equal(genuineBypass.risks.length, 1)
  assert.equal(genuineBypass.risks[0].riskLevel, 'Low')
})

function buildControlledScenarioA() {
  const repoPullsPanelSource = [
    "import { useEffect, useState } from 'react'",
    "import { fetchPulls } from '../../../services/pullsApi.ts'",
    'export function RepoPullsPanel({ selectedRepo }: { selectedRepo: string }) {',
    '  const [pulls, setPulls] = useState<string[]>([])',
    '  const [isLoading, setIsLoading] = useState(false)',
    '  const [error, setError] = useState<string | null>(null)',
    '  useEffect(() => {',
    '    setIsLoading(true)',
    '    setError(null)',
    '    fetchPulls(selectedRepo)',
    '      .then((data) => {',
    '        setPulls(data)',
    '        setIsLoading(false)',
    '      })',
    '      .catch((err: unknown) => {',
    '        setPulls([])',
    '        setError(err instanceof Error ? err.message : "Failed to load pull requests.")',
    '        setIsLoading(false)',
    '      })',
    '  }, [selectedRepo])',
    '  return { pulls, isLoading, error }',
    '}',
  ].join('\n')

  const sourceFiles = [
    {
      path: 'src/services/pullsApi.ts',
      content:
        'export async function fetchPulls(repo: string, signal?: AbortSignal): Promise<string[]> {\n  const res = await fetch(`/api/repos/${repo}/pulls`, { signal })\n  return (await res.json()) as string[]\n}',
    },
    {
      path: 'src/features/analysis/components/RepoPullsPanel.tsx',
      content: repoPullsPanelSource,
    },
    {
      path: 'src/app/App.tsx',
      content:
        "import { RepoPullsPanel } from '../features/analysis/components/RepoPullsPanel.tsx'\nexport default function App() { return <RepoPullsPanel selectedRepo=\"acme/web\" /> }",
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 50,
    headSha: 'scena01',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/RepoPullsPanel.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  return {
    repository: 'smitabahalkar/changelens',
    pullNumber: 50,
    pullTitle: 'Fetch pull requests when selectedRepo changes',
    headSha: 'scena01',
    diffFiles: [
      {
        filename: 'src/features/analysis/components/RepoPullsPanel.tsx',
        status: 'modified',
        additions: 14,
        deletions: 0,
        patch: [
          '@@ -7,6 +7,14 @@',
          '+  useEffect(() => {',
          '+    setIsLoading(true)',
          '+    setError(null)',
          '+    fetchPulls(selectedRepo)',
          '+      .then((data) => {',
          '+        setPulls(data)',
          '+        setIsLoading(false)',
          '+      })',
          '+      .catch((err: unknown) => {',
          '+        setPulls([])',
          '+        setError(err instanceof Error ? err.message : "Failed to load pull requests.")',
          '+        setIsLoading(false)',
          '+      })',
          '+  }, [selectedRepo])',
        ].join('\n'),
      },
    ],
    impactResult,
    sourceFiles,
  }
}

function buildControlledScenarioB() {
  const asyncRequestSource = [
    'export function isAbortedRequest(signal: AbortSignal, error: unknown): boolean {',
    '  return signal.aborted || (error instanceof DOMException && error.name === "AbortError")',
    '}',
    'export async function executeAbortableRequest<T>({',
    '  signal, request, fallbackErrorMessage, onSuccess, onError,',
    '}: {',
    '  signal: AbortSignal',
    '  request: () => Promise<T>',
    '  fallbackErrorMessage: string',
    '  onSuccess: (data: T) => void',
    '  onError: (message: string) => void',
    '}): Promise<void> {',
    '  try {',
    '    const data = await request()',
    '    if (signal.aborted) return',
    '    onSuccess(data)',
    '  } catch (error: unknown) {',
    '    if (isAbortedRequest(signal, error)) return',
    '    onError(error instanceof Error && error.message ? error.message : fallbackErrorMessage)',
    '  }',
    '}',
  ].join('\n')

  const repoPullsPanelSource = [
    "import { useEffect, useState } from 'react'",
    "import { fetchPulls } from '../../../services/pullsApi.ts'",
    "import { executeAbortableRequest } from '../services/asyncRequest.ts'",
    'export function RepoPullsPanel({ selectedRepo }: { selectedRepo: string }) {',
    '  const [pulls, setPulls] = useState<string[]>([])',
    '  const [isLoading, setIsLoading] = useState(false)',
    '  const [error, setError] = useState<string | null>(null)',
    '  useEffect(() => {',
    '    const controller = new AbortController()',
    '    setIsLoading(true)',
    '    setError(null)',
    '    void executeAbortableRequest({',
    '      signal: controller.signal,',
    '      request: () => fetchPulls(selectedRepo, controller.signal),',
    '      fallbackErrorMessage: "Failed to load pull requests.",',
    '      onSuccess: (data) => {',
    '        setPulls(data)',
    '        setIsLoading(false)',
    '      },',
    '      onError: (message) => {',
    '        setPulls([])',
    '        setError(message)',
    '        setIsLoading(false)',
    '      },',
    '    })',
    '    return () => {',
    '      controller.abort()',
    '    }',
    '  }, [selectedRepo])',
    '  return { pulls, isLoading, error }',
    '}',
  ].join('\n')

  const sourceFiles = [
    {
      path: 'src/services/pullsApi.ts',
      content:
        'export async function fetchPulls(repo: string, signal?: AbortSignal): Promise<string[]> {\n  const res = await fetch(`/api/repos/${repo}/pulls`, { signal })\n  return (await res.json()) as string[]\n}',
    },
    {
      path: 'src/features/analysis/services/asyncRequest.ts',
      content: asyncRequestSource,
    },
    {
      path: 'src/features/analysis/components/RepoPullsPanel.tsx',
      content: repoPullsPanelSource,
    },
    {
      path: 'src/app/App.tsx',
      content:
        "import { RepoPullsPanel } from '../features/analysis/components/RepoPullsPanel.tsx'\nexport default function App() { return <RepoPullsPanel selectedRepo=\"acme/web\" /> }",
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 51,
    headSha: 'scenb01',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/RepoPullsPanel.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  return {
    repository: 'smitabahalkar/changelens',
    pullNumber: 51,
    pullTitle: 'Guard repository pull request fetch with AbortController',
    headSha: 'scenb01',
    diffFiles: [
      {
        filename: 'src/features/analysis/components/RepoPullsPanel.tsx',
        status: 'modified',
        additions: 22,
        deletions: 0,
        patch: [
          '@@ -8,6 +8,22 @@',
          '+  useEffect(() => {',
          '+    const controller = new AbortController()',
          '+    setIsLoading(true)',
          '+    setError(null)',
          '+    void executeAbortableRequest({',
          '+      signal: controller.signal,',
          '+      request: () => fetchPulls(selectedRepo, controller.signal),',
          '+      fallbackErrorMessage: "Failed to load pull requests.",',
          '+      onSuccess: (data) => {',
          '+        setPulls(data)',
          '+        setIsLoading(false)',
          '+      },',
          '+      onError: (message) => {',
          '+        setPulls([])',
          '+        setError(message)',
          '+        setIsLoading(false)',
          '+      },',
          '+    })',
          '+    return () => {',
          '+      controller.abort()',
          '+    }',
          '+  }, [selectedRepo])',
        ].join('\n'),
      },
    ],
    impactResult,
    sourceFiles,
  }
}

test('controlled Scenario A: genuine unguarded repository fetch race passes grounding and validation', () => {
  const input = buildControlledScenarioA()
  const context = buildFocusedAiContext(input)
  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  // Verify focused context includes changed component, consumer, and API helper
  assert.ok(
    context.includedSourcePaths.includes(
      'src/features/analysis/components/RepoPullsPanel.tsx',
    ),
  )
  assert.ok(context.includedSourcePaths.includes('src/app/App.tsx'))
  assert.ok(context.includedSourcePaths.includes('src/services/pullsApi.ts'))
  assert.ok(context.promptText.includes('L7:   useEffect(() => {'))
  assert.ok(context.promptText.includes('L10:     fetchPulls(selectedRepo)'))
  assert.ok(context.promptText.includes('L12:         setPulls(data)'))

  const result = parseAndValidateAiResponse(
    JSON.stringify({
      summary:
        'Switching selectedRepo without cancelling or guarding in-flight fetchPulls requests can overwrite current pull request state with stale data or errors.',
      risks: [
        {
          title: 'Stale fetchPulls response overwrites newly selected repository state',
          description:
            'If a user switches selectedRepo from repo-a to repo-b before repo-a finishes, the slower repo-a response or error unconditionally calls setPulls, setError, and setIsLoading(false), overwriting repo-b state.',
          rationale:
            'The useEffect at lines 7-20 invokes fetchPulls(selectedRepo) without AbortController cancellation, a cleanup function, or a request-sequence check on either the .then or .catch handler.',
          affectedFiles: [
            'src/features/analysis/components/RepoPullsPanel.tsx',
            'src/app/App.tsx',
          ],
          evidence: [
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 7,
              snippet: 'useEffect(() => {',
            },
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 10,
              snippet: 'fetchPulls(selectedRepo)',
            },
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 12,
              snippet: 'setPulls(data)',
            },
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 17,
              snippet:
                'setError(err instanceof Error ? err.message : "Failed to load pull requests.")',
            },
          ],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [
        {
          title: 'Verify slower initial repository fetch does not overwrite newer selection',
          targetFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          behaviorToTest:
            'Start the fetchPulls request for repo-a and keep it pending, switch selectedRepo to repo-b while RepoPullsPanel remains mounted, resolve repo-b first, then resolve or reject repo-a afterward.',
          expectedResult:
            'RepoPullsPanel keeps displaying repo-b pull requests with no stale overwrite or error from repo-a.',
          relatedRiskTitle:
            'Stale fetchPulls response overwrites newly selected repository state',
          priority: 'High',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(result.status, 'completed')
  assert.equal(result.validationRejectionReasons, undefined)
  assert.equal(result.risks.length, 1)
  assert.deepEqual(result.risks[0].affectedFiles, [
    'src/features/analysis/components/RepoPullsPanel.tsx',
    'src/app/App.tsx',
  ])
  assert.equal(result.risks[0].evidence.length, 4)
  assert.equal(result.risks[0].evidence[0].line, 7)
  assert.equal(result.risks[0].evidence[1].line, 10)
  assert.equal(result.risks[0].evidence[2].line, 12)
  assert.equal(result.risks[0].evidence[3].line, 17)
  assert.equal(result.risks[0].riskLevel, 'High')
  assert.equal(result.risks[0].confidence, 'High')
  assert.equal(result.regressionTests.length, 1)
})

test('controlled Scenario B: AbortController and executeAbortableRequest protection accepts zero-risk and rejects ignored-safeguard claims', () => {
  const input = buildControlledScenarioB()
  const context = buildFocusedAiContext(input)
  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  // Verify focused context exposes the full safeguard execution path
  assert.ok(
    context.includedSourcePaths.includes(
      'src/features/analysis/services/asyncRequest.ts',
    ),
  )
  assert.ok(context.promptText.includes('new AbortController()'))
  assert.ok(context.promptText.includes('fetchPulls(selectedRepo, controller.signal)'))
  assert.ok(context.promptText.includes('executeAbortableRequest'))
  assert.ok(context.promptText.includes('if (signal.aborted) return'))
  assert.ok(context.promptText.includes('isAbortedRequest(signal, error)'))
  assert.ok(context.promptText.includes('controller.abort()'))

  // 1. Clean zero-risk response is accepted
  const zeroRisk = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'No significant behavioral risk identified from the available evidence.',
      risks: [],
      regressionTests: [],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )
  assert.equal(zeroRisk.status, 'completed')
  assert.equal(zeroRisk.risks.length, 0)
  assert.equal(zeroRisk.regressionTests.length, 0)
  assert.equal(
    zeroRisk.insufficientEvidenceNote,
    'No significant behavioral risk identified from the available evidence.',
  )

  // 2. False stale-response claim ignoring AbortController/executeAbortableRequest is rejected
  const falseRaceClaim = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Potential race condition in repository pull request fetching.',
      risks: [
        {
          title: 'Potential Race Condition in Data Fetching',
          description:
            'Rapidly switching selectedRepo can cause stale pull request data from an older request to overwrite the UI.',
          rationale:
            'Because fetchPulls is asynchronous, a slower request for a previous repository may finish later and call setPulls with outdated results.',
          affectedFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          evidence: [
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 14,
              snippet: 'request: () => fetchPulls(selectedRepo, controller.signal),',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Switch repositories rapidly while fetchPulls is pending',
          targetFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          behaviorToTest:
            'Select repo-a with a delayed fetchPulls response then switch selectedRepo to repo-b and inspect pulls state.',
          expectedResult:
            'Only repo-b pull requests appear without stale data from repo-a.',
          relatedRiskTitle: 'Potential Race Condition in Data Fetching',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(falseRaceClaim.status, 'error')
  assert.equal(falseRaceClaim.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    falseRaceClaim.validationRejectionReasons?.includes(
      'ignored_existing_safeguard',
    ),
  )
})

test('controlled Scenario A: rejects outdated React unmount warning and unmount-console-only test', () => {
  const input = buildControlledScenarioA()
  const context = buildFocusedAiContext(input)
  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  // 1. Outdated React <=17 unmount setState warning + console-warning test is rejected
  const outdatedUnmountWarning = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Async fetch in useEffect lacks unmount cleanup.',
      risks: [
        {
          title: 'Potential stale state updates on unmounted component',
          description:
            'If RepoPullsPanel unmounts while fetchPulls is still in flight, setPulls and setIsLoading will be called on an unmounted component.',
          rationale:
            'The useEffect at line 7 does not return a cleanup function, which can cause warnings in the console and memory leaks when state updates run after unmount.',
          affectedFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          evidence: [
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 10,
              snippet: 'fetchPulls(selectedRepo)',
            },
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 12,
              snippet: 'setPulls(data)',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Verify no console warnings when component unmounts during fetch',
          targetFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          behaviorToTest:
            'Render RepoPullsPanel with a slow fetchPulls response and unmount the component before the promise resolves.',
          expectedResult:
            'No errors or warnings in the console related to state updates on unmounted components.',
          relatedRiskTitle:
            'Potential stale state updates on unmounted component',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(outdatedUnmountWarning.status, 'error')
  assert.equal(outdatedUnmountWarning.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    outdatedUnmountWarning.validationRejectionReasons?.includes(
      'outdated_unmount_warning',
    ),
  )
  assert.ok(
    outdatedUnmountWarning.validationRejectionReasons?.includes('generic_test'),
  )

  // 2. Valid mounted stale-response race paired ONLY with an unmount-console-only test is rejected
  const raceWithUnmountOnlyTest = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Switching repositories can cause stale fetchPulls overwrite.',
      risks: [
        {
          title: 'Stale fetchPulls response overwrites newly selected repository state',
          description:
            'Switching selectedRepo from repo-a to repo-b while mounted allows a slower repo-a response to overwrite repo-b pulls state.',
          rationale:
            'fetchPulls(selectedRepo) has no AbortController or request-id guard, so the earlier promise resolution still calls setPulls(data).',
          affectedFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          evidence: [
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 10,
              snippet: 'fetchPulls(selectedRepo)',
            },
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 12,
              snippet: 'setPulls(data)',
            },
          ],
          riskLevel: 'High',
          confidence: 'High',
        },
      ],
      regressionTests: [
        {
          title: 'Unmount component during pending fetch',
          targetFiles: ['src/features/analysis/components/RepoPullsPanel.tsx'],
          behaviorToTest:
            'Trigger fetchPulls and unmount RepoPullsPanel before resolution.',
          expectedResult:
            'No warnings in the console after unmount.',
          relatedRiskTitle:
            'Stale fetchPulls response overwrites newly selected repository state',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(raceWithUnmountOnlyTest.status, 'error')
  assert.equal(raceWithUnmountOnlyTest.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    raceWithUnmountOnlyTest.validationRejectionReasons?.includes('generic_test'),
  )
  assert.ok(
    raceWithUnmountOnlyTest.validationRejectionReasons?.includes(
      'missing_matching_test',
    ),
  )
})

test('validator preserves genuine external resource leak risks on unmount', () => {
  const sourceFiles = [
    {
      path: 'src/features/analysis/components/ResizeWatcher.tsx',
      content: [
        "import { useEffect, useState } from 'react'",
        'export function ResizeWatcher() {',
        '  const [width, setWidth] = useState(window.innerWidth)',
        '  useEffect(() => {',
        '    const handleResize = () => setWidth(window.innerWidth)',
        "    window.addEventListener('resize', handleResize)",
        '  }, [])',
        '  return <div>{width}</div>',
        '}',
      ].join('\n'),
    },
  ]

  const impactResult = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 103,
    headSha: 'fixture-resource-leak',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/ResizeWatcher.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: sourceFiles.map((f) => f.path),
    sourceFiles,
  })

  const context = buildFocusedAiContext({
    repository: 'smitabahalkar/changelens',
    pullNumber: 103,
    pullTitle: 'Track window width in ResizeWatcher',
    headSha: 'fixture-resource-leak',
    diffFiles: [
      {
        filename: 'src/features/analysis/components/ResizeWatcher.tsx',
        status: 'modified',
        additions: 4,
        deletions: 0,
        patch: [
          '@@ -4,0 +4,4 @@',
          '+  useEffect(() => {',
          '+    const handleResize = () => setWidth(window.innerWidth)',
          "+    window.addEventListener('resize', handleResize)",
          '+  }, [])',
        ].join('\n'),
      },
    ],
    impactResult,
    sourceFiles,
  })

  const result = parseAndValidateAiResponse(
    JSON.stringify({
      summary: 'Unremoved window resize event listener persists after component unmount.',
      risks: [
        {
          title: 'Leaked window resize event listener after unmount',
          description:
            'Mounting and unmounting ResizeWatcher repeatedly registers duplicate window resize event listeners that remain active after unmount.',
          rationale:
            "useEffect registers window.addEventListener('resize', handleResize) at line 6 without returning a cleanup function calling removeEventListener.",
          affectedFiles: ['src/features/analysis/components/ResizeWatcher.tsx'],
          evidence: [
            {
              file: 'src/features/analysis/components/ResizeWatcher.tsx',
              line: 6,
              snippet: "window.addEventListener('resize', handleResize)",
            },
          ],
          riskLevel: 'Medium',
          confidence: 'High',
        },
      ],
      regressionTests: [
        {
          title: 'Verify window resize event listener is removed on unmount',
          targetFiles: ['src/features/analysis/components/ResizeWatcher.tsx'],
          behaviorToTest:
            'Mount ResizeWatcher, unmount it, and spy on window.removeEventListener or dispatch a resize event.',
          expectedResult:
            'The resize event listener registered by ResizeWatcher is removed upon unmount and does not fire on subsequent resize events.',
          relatedRiskTitle: 'Leaked window resize event listener after unmount',
          priority: 'Medium',
        },
      ],
    }),
    context.knownFiles,
    { provider: 'openai', model: 'gpt-4o-mini' },
    context.grounding,
  )

  assert.equal(result.status, 'completed')
  assert.equal(result.risks.length, 1)
  assert.equal(result.regressionTests.length, 1)
})

test('prompt includes safeguard execution-path tracing, mounted evidence guidance, and 5-step race test instructions', async () => {
  const input = buildControlledScenarioB()
  let capturedSystemPrompt = ''

  const mockFetch: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      messages?: Array<{ role: string; content: string }>
    }
    capturedSystemPrompt =
      body.messages?.find((m) => m.role === 'system')?.content ?? ''

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary:
                  'No significant behavioral risk identified from the available evidence.',
                risks: [],
                regressionTests: [],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const result = await analyzePullRequestRisksWithAi(input, {
    env: { OPENAI_API_KEY: 'test-key-never-logged' },
    fetchImpl: mockFetch,
  })

  assert.equal(result.status, 'completed')
  assert.equal(result.risks.length, 0)
  assert.equal(result.regressionTests.length, 0)
  assert.ok(
    capturedSystemPrompt.includes(
      'request initiation -> signal propagation -> cancellation -> helper behavior -> success callback -> error callback -> state update',
    ),
  )
  assert.ok(
    capturedSystemPrompt.includes(
      'Do NOT assume that the presence of AbortController automatically prevents races',
    ),
  )
  assert.ok(
    capturedSystemPrompt.includes(
      'rather than merely citing the useEffect dependency array line',
    ),
  )
  assert.ok(
    capturedSystemPrompt.includes(
      'Avoid contradictory wording such as waiting for A to complete before switching to B',
    ),
  )
})

test('AST guard verifier detects same-block abort guards and preserves genuine bypasses', () => {
  const guardedSource = [
    'export async function run(signal: AbortSignal, req: () => Promise<string>, onSuccess: (v: string) => void, onError: (m: string) => void) {',
    '  try {',
    '    const data = await req()',
    '    if (signal.aborted) return',
    '    onSuccess(data)',
    '  } catch (error) {',
    '    if (isAbortedRequest(signal, error)) return',
    '    onError("failed")',
    '  }',
    '}',
  ].join('\n')

  assert.equal(hasPrecedingBlockAbortGuard(guardedSource, 5, 'helper.ts'), true)
  assert.equal(hasPrecedingBlockAbortGuard(guardedSource, 8, 'helper.ts'), true)

  // Intervening await invalidates an earlier guard
  const preAwaitOnlySource = [
    'export async function run(signal: AbortSignal, req: () => Promise<string>, onSuccess: (v: string) => void) {',
    '  if (signal.aborted) return',
    '  const data = await req()',
    '  onSuccess(data)',
    '}',
  ].join('\n')
  assert.equal(
    hasPrecedingBlockAbortGuard(preAwaitOnlySource, 4, 'helper.ts'),
    false,
  )

  // AbortError-only catch guard does NOT prove signal.aborted is false
  const abortErrorOnlySource = [
    'export async function run(signal: AbortSignal, req: () => Promise<string>, onError: (m: string) => void) {',
    '  try {',
    '    await req()',
    '  } catch (err) {',
    '    if (err instanceof DOMException && err.name === "AbortError") return',
    '    onError("failed")',
    '  }',
    '}',
  ].join('\n')
  assert.equal(
    hasPrecedingBlockAbortGuard(abortErrorOnlySource, 6, 'helper.ts'),
    false,
  )

  // Conjunctive guard (signal.aborted && otherFlag) does NOT guarantee !signal.aborted
  const conjunctiveGuardSource = [
    'export async function run(signal: AbortSignal, strict: boolean, onSuccess: () => void) {',
    '  if (signal.aborted && strict) return',
    '  onSuccess()',
    '}',
  ].join('\n')
  assert.equal(
    hasPrecedingBlockAbortGuard(conjunctiveGuardSource, 3, 'helper.ts'),
    false,
  )
})

test('controlled Scenario B: AST verifier rejects hallucinated missing-signal-check bypass claim on onSuccess', () => {
  const input = buildControlledScenarioB()
  const context = buildFocusedAiContext(input)
  const meta = { provider: 'openai' as const, model: 'gpt-4o-mini' }

  const hallucinatedBypass = parseAndValidateAiResponse(
    JSON.stringify({
      summary:
        'Potential stale data risk if RepoPullsPanel remains mounted while requests are in progress.',
      risks: [
        {
          title: 'Stale Data Risk on Concurrent Fetch Requests',
          description:
            'If a user switches selectedRepo while a fetch request is still in progress, the earlier response may overwrite state with stale data.',
          rationale:
            'The relevant code is in executeAbortableRequest where the onSuccess callback is called without checking the signal state after the request completes.',
          affectedFiles: [
            'src/features/analysis/components/RepoPullsPanel.tsx',
          ],
          evidence: [
            {
              file: 'src/features/analysis/components/RepoPullsPanel.tsx',
              line: 18,
              snippet: 'setPulls(data)',
            },
            {
              file: 'src/features/analysis/services/asyncRequest.ts',
              line: 16,
              snippet: 'onSuccess(data)',
            },
          ],
          riskLevel: 'Medium',
          confidence: 'Medium',
        },
      ],
      regressionTests: [
        {
          title: 'Test for Stale Data on Concurrent Fetch Requests',
          targetFiles: [
            'src/features/analysis/components/RepoPullsPanel.tsx',
          ],
          behaviorToTest:
            'Start a fetch request for selectedRepo A, switch to selectedRepo B while A is pending, resolve B first then resolve A.',
          expectedResult:
            'The UI displays results for selectedRepo B and does not revert to A.',
          relatedRiskTitle: 'Stale Data Risk on Concurrent Fetch Requests',
          priority: 'High',
        },
      ],
    }),
    context.knownFiles,
    meta,
    context.grounding,
  )

  assert.equal(hallucinatedBypass.status, 'error')
  assert.equal(hallucinatedBypass.errorCode, 'AI_INVALID_RESPONSE')
  assert.ok(
    hallucinatedBypass.validationRejectionReasons?.includes(
      'ignored_existing_safeguard',
    ),
  )
})
