import assert from 'node:assert/strict'
import test from 'node:test'
import {
  analyzeStaticImpact,
  resolveRelativeModulePath,
} from '../src/services/impactAnalysis.service.js'

test('detects reverse dependency when importing with explicit .tsx extension', () => {
  const result = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 1,
    headSha: 'abc1234',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/PullRequestFiles.tsx',
        status: 'added',
      },
    ],
    allRepositoryFilePaths: [
      'src/features/analysis/components/PullRequestFiles.tsx',
      'src/features/analysis/components/NewAnalysis.tsx',
      'src/features/dashboard/components/Dashboard.tsx',
    ],
    sourceFiles: [
      {
        path: 'src/features/analysis/components/PullRequestFiles.tsx',
        content: `
          export interface PullRequestFilesProps { pullRequestNumber: number }
          export function PullRequestFiles({ pullRequestNumber }: PullRequestFilesProps) {
            return null
          }
        `,
      },
      {
        path: 'src/features/analysis/components/NewAnalysis.tsx',
        content: [
          "import { useState } from 'react'",
          "import { PullRequestFiles } from './PullRequestFiles.tsx'",
          'export function NewAnalysis() { return <PullRequestFiles pullRequestNumber={1} /> }',
        ].join('\n'),
      },
      {
        path: 'src/features/dashboard/components/Dashboard.tsx',
        content: 'export function Dashboard() { return null }',
      },
    ],
  })

  assert.equal(result.analysisSummary.totalChangedFiles, 1)
  assert.equal(result.analysisSummary.analyzedChangedTsFiles, 1)
  assert.equal(result.analysisSummary.directlyDependentFilesCount, 1)
  assert.equal(result.analysisSummary.indirectlyDependentFilesCount, 0)
  assert.equal(result.analysisSummary.totalDependencyRelationships, 1)
  assert.deepEqual(
    result.directDependents.map((file) => file.filename),
    ['src/features/analysis/components/NewAnalysis.tsx'],
  )

  const [relationship] = result.dependencyRelationships
  assert.equal(
    relationship.sourceFile,
    'src/features/analysis/components/NewAnalysis.tsx',
  )
  assert.equal(
    relationship.targetFile,
    'src/features/analysis/components/PullRequestFiles.tsx',
  )
  assert.equal(relationship.importPath, './PullRequestFiles.tsx')
  assert.equal(
    relationship.importStatement,
    "import { PullRequestFiles } from './PullRequestFiles.tsx'",
  )
  assert.equal(relationship.depth, 1)
  assert.deepEqual(relationship.namedImports, ['PullRequestFiles'])
  assert.deepEqual(relationship.matchedExports, ['PullRequestFiles'])
  assert.equal(relationship.line, 2)
})

test('detects reverse dependency for extensionless relative imports', () => {
  const result = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    headSha: 'def5678',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/PullRequestFiles.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: [
      'src/features/analysis/components/PullRequestFiles.tsx',
      'src/features/analysis/components/NewAnalysis.tsx',
    ],
    sourceFiles: [
      {
        path: 'src/features/analysis/components/PullRequestFiles.tsx',
        content: 'export function PullRequestFiles() { return null }',
      },
      {
        path: 'src/features/analysis/components/NewAnalysis.tsx',
        content:
          "import { PullRequestFiles } from './PullRequestFiles'\nexport const x = PullRequestFiles",
      },
    ],
  })

  assert.equal(result.impactedFiles.length, 1)
  assert.equal(
    result.impactedFiles[0].filename,
    'src/features/analysis/components/NewAnalysis.tsx',
  )
  assert.equal(result.dependencyRelationships[0].importPath, './PullRequestFiles')
  assert.equal(
    result.dependencyRelationships[0].importStatement,
    "import { PullRequestFiles } from './PullRequestFiles'",
  )
})

test('resolves relative .ts, .tsx, .js, .jsx, and index module paths', () => {
  const knownFiles = new Set([
    'src/utils/math.ts',
    'src/components/Card.tsx',
    'src/components/Button/index.tsx',
    'src/legacy/helper.js',
    'src/legacy/Badge.jsx',
    'src/barrel/index.ts',
  ])

  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../utils/math.ts', knownFiles),
    'src/utils/math.ts',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../utils/math.js', knownFiles),
    'src/utils/math.ts',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../utils/math', knownFiles),
    'src/utils/math.ts',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../components/Card.tsx', knownFiles),
    'src/components/Card.tsx',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../components/Card.jsx', knownFiles),
    'src/components/Card.tsx',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../components/Button', knownFiles),
    'src/components/Button/index.tsx',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../legacy/helper.js', knownFiles),
    'src/legacy/helper.js',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../legacy/Badge.jsx', knownFiles),
    'src/legacy/Badge.jsx',
  )
  assert.equal(
    resolveRelativeModulePath('src/app/App.tsx', '../barrel', knownFiles),
    'src/barrel/index.ts',
  )
})

test('supports default imports, re-exports, dynamic imports, and path normalization without false positives', () => {
  const result = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 3,
    headSha: '9876543',
    changedFiles: [
      { filename: './src/utils/format.ts', status: 'modified' },
    ],
    allRepositoryFilePaths: [
      'src/utils/format.ts',
      'src/features/DefaultConsumer.tsx',
      'src/features/Barrel.ts',
      'src/features/LazyLoader.ts',
      'src/other/format.ts',
      'src/features/Unrelated.tsx',
    ],
    sourceFiles: [
      {
        path: '/src/utils/format.ts',
        content: 'export default function formatDate() { return "" }',
      },
      {
        path: 'src/features/DefaultConsumer.tsx',
        content: "import formatDate from '../utils/format.ts'",
      },
      {
        path: 'src/features/Barrel.ts',
        content: "export { default as formatDate } from '../utils/format'",
      },
      {
        path: 'src/features/LazyLoader.ts',
        content: "export const load = () => import('../utils/format.js')",
      },
      {
        path: 'src/other/format.ts',
        content: 'export default function otherFormat() { return "" }',
      },
      {
        path: 'src/features/Unrelated.tsx',
        content: "import otherFormat from '../other/format.ts'",
      },
    ],
  })

  assert.deepEqual(
    result.impactedFiles.map((f) => f.filename),
    [
      'src/features/Barrel.ts',
      'src/features/DefaultConsumer.tsx',
      'src/features/LazyLoader.ts',
    ],
  )
  assert.equal(
    result.impactedFiles.some((f) => f.filename === 'src/features/Unrelated.tsx'),
    false,
  )
})

test('traces a two-hop dependency chain (PullRequestFiles.tsx -> NewAnalysis.tsx -> App.tsx)', () => {
  const result = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 1,
    headSha: '2hop001',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/PullRequestFiles.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: [
      'src/features/analysis/components/PullRequestFiles.tsx',
      'src/features/analysis/components/NewAnalysis.tsx',
      'src/app/App.tsx',
      'src/features/dashboard/components/Dashboard.tsx',
    ],
    sourceFiles: [
      {
        path: 'src/features/analysis/components/PullRequestFiles.tsx',
        content: 'export function PullRequestFiles() { return null }',
      },
      {
        path: 'src/features/analysis/components/NewAnalysis.tsx',
        content: [
          "import { PullRequestFiles } from './PullRequestFiles.tsx'",
          'export function NewAnalysis() { return <PullRequestFiles /> }',
        ].join('\n'),
      },
      {
        path: 'src/app/App.tsx',
        content: [
          "import { NewAnalysis } from '../features/analysis/components/NewAnalysis.tsx'",
          'export function App() { return <NewAnalysis /> }',
        ].join('\n'),
      },
      {
        path: 'src/features/dashboard/components/Dashboard.tsx',
        content: 'export function Dashboard() { return null }',
      },
    ],
  })

  assert.equal(result.analysisSummary.directlyDependentFilesCount, 1)
  assert.equal(result.analysisSummary.indirectlyDependentFilesCount, 1)
  assert.equal(result.analysisSummary.maxDependencyDepth, 2)

  assert.equal(
    result.directDependents[0].filename,
    'src/features/analysis/components/NewAnalysis.tsx',
  )
  assert.equal(result.directDependents[0].depth, 1)
  assert.deepEqual(result.directDependents[0].dependencyPath, [
    'src/features/analysis/components/PullRequestFiles.tsx',
    'src/features/analysis/components/NewAnalysis.tsx',
  ])

  assert.equal(result.indirectDependents[0].filename, 'src/app/App.tsx')
  assert.equal(result.indirectDependents[0].depth, 2)
  assert.equal(
    result.indirectDependents[0].verificationStatus,
    'indirect_verified',
  )
  assert.deepEqual(result.indirectDependents[0].dependencyPath, [
    'src/features/analysis/components/PullRequestFiles.tsx',
    'src/features/analysis/components/NewAnalysis.tsx',
    'src/app/App.tsx',
  ])
  assert.equal(result.indirectDependents[0].evidence.length, 2)
})

test('traces a three-hop dependency chain accurately', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 10,
    headSha: '3hop001',
    changedFiles: [{ filename: 'src/core/price.ts', status: 'modified' }],
    allRepositoryFilePaths: [
      'src/core/price.ts',
      'src/hooks/useCart.ts',
      'src/components/CartPanel.tsx',
      'src/pages/CheckoutPage.tsx',
    ],
    sourceFiles: [
      {
        path: 'src/core/price.ts',
        content: 'export function formatPrice(n: number) { return String(n) }',
      },
      {
        path: 'src/hooks/useCart.ts',
        content:
          "import { formatPrice } from '../core/price.ts'\nexport function useCart() { return formatPrice(10) }",
      },
      {
        path: 'src/components/CartPanel.tsx',
        content:
          "import { useCart } from '../hooks/useCart.ts'\nexport function CartPanel() { return useCart() }",
      },
      {
        path: 'src/pages/CheckoutPage.tsx',
        content:
          "import { CartPanel } from '../components/CartPanel.tsx'\nexport function CheckoutPage() { return <CartPanel /> }",
      },
    ],
  })

  assert.equal(result.analysisSummary.directlyDependentFilesCount, 1)
  assert.equal(result.analysisSummary.indirectlyDependentFilesCount, 2)
  assert.equal(result.analysisSummary.maxDependencyDepth, 3)

  assert.deepEqual(
    result.impactedFiles.map((item) => [item.filename, item.depth]),
    [
      ['src/hooks/useCart.ts', 1],
      ['src/components/CartPanel.tsx', 2],
      ['src/pages/CheckoutPage.tsx', 3],
    ],
  )
  assert.deepEqual(result.indirectDependents[1].dependencyPath, [
    'src/core/price.ts',
    'src/hooks/useCart.ts',
    'src/components/CartPanel.tsx',
    'src/pages/CheckoutPage.tsx',
  ])
})

test('handles circular dependencies without infinite loops or duplicate entries', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 11,
    headSha: 'cycle01',
    changedFiles: [{ filename: 'src/a.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
    sourceFiles: [
      { path: 'src/a.ts', content: "import { c } from './c.ts'\nexport const a = 1" },
      { path: 'src/b.ts', content: "import { a } from './a.ts'\nexport const b = a" },
      { path: 'src/c.ts', content: "import { b } from './b.ts'\nexport const c = b" },
    ],
  })

  assert.deepEqual(
    result.impactedFiles.map((item) => [item.filename, item.depth]),
    [
      ['src/b.ts', 1],
      ['src/c.ts', 2],
    ],
  )
})

test('identifies multiple importers of one changed file', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 12,
    headSha: 'multi01',
    changedFiles: [{ filename: 'src/shared/auth.ts', status: 'modified' }],
    allRepositoryFilePaths: [
      'src/shared/auth.ts',
      'src/features/Login.tsx',
      'src/features/Header.tsx',
      'src/services/session.ts',
    ],
    sourceFiles: [
      { path: 'src/shared/auth.ts', content: 'export function getToken() { return "" }' },
      { path: 'src/features/Login.tsx', content: "import { getToken } from '../shared/auth.ts'" },
      { path: 'src/features/Header.tsx', content: "import { getToken } from '../shared/auth.ts'" },
      { path: 'src/services/session.ts', content: "import { getToken } from '../shared/auth.ts'" },
    ],
  })

  assert.equal(result.directDependents.length, 3)
  assert.deepEqual(
    result.directDependents.map((item) => item.filename),
    [
      'src/features/Header.tsx',
      'src/features/Login.tsx',
      'src/services/session.ts',
    ],
  )
})

test('deduplicates when two changed files share a dependent', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 13,
    headSha: 'shared1',
    changedFiles: [
      { filename: 'src/utils/a.ts', status: 'modified' },
      { filename: 'src/utils/b.ts', status: 'modified' },
    ],
    allRepositoryFilePaths: [
      'src/utils/a.ts',
      'src/utils/b.ts',
      'src/features/Consumer.tsx',
    ],
    sourceFiles: [
      { path: 'src/utils/a.ts', content: 'export const fnA = () => 1' },
      { path: 'src/utils/b.ts', content: 'export const fnB = () => 2' },
      {
        path: 'src/features/Consumer.tsx',
        content: [
          "import { fnA } from '../utils/a.ts'",
          "import { fnB } from '../utils/b.ts'",
        ].join('\n'),
      },
    ],
  })

  assert.equal(result.impactedFiles.length, 1)
  assert.equal(result.directDependents.length, 1)
  assert.deepEqual(result.directDependents[0].dependsOn, [
    'src/utils/a.ts',
    'src/utils/b.ts',
  ])
  assert.equal(result.directDependents[0].relationshipCount, 2)
})

test('deduplicates duplicate imports from the same file to the same target', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 14,
    headSha: 'dup0001',
    changedFiles: [{ filename: 'src/types/user.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/types/user.ts', 'src/features/Profile.tsx'],
    sourceFiles: [
      {
        path: 'src/types/user.ts',
        content: 'export type User = { id: string }\nexport const defaultUser = { id: "0" }',
      },
      {
        path: 'src/features/Profile.tsx',
        content: [
          "import type { User } from '../types/user.ts'",
          "import { defaultUser } from '../types/user.ts'",
        ].join('\n'),
      },
    ],
  })

  assert.equal(result.impactedFiles.length, 1)
  assert.equal(result.directDependents.length, 1)
  assert.equal(result.directDependents[0].evidence.length, 2)
})

test('warns on unresolved relative imports without classifying them as verified dependencies', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 15,
    headSha: 'unres01',
    changedFiles: [{ filename: 'src/core/calc.ts', status: 'modified' }],
    allRepositoryFilePaths: ['src/core/calc.ts', 'src/features/Broken.tsx'],
    sourceFiles: [
      { path: 'src/core/calc.ts', content: 'export const calc = () => 1' },
      {
        path: 'src/features/Broken.tsx',
        content: "import { missing } from './doesNotExist.ts'",
      },
    ],
  })

  assert.equal(result.impactedFiles.length, 0)
  assert.equal(result.dependencyRelationships.length, 0)
  assert.ok(
    result.warnings.some((warning) =>
      warning.includes('unresolved relative import'),
    ),
  )
})

test('enforces maximum traversal depth and emits a coverage warning when truncated', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 16,
    headSha: 'depth01',
    maxDepth: 2,
    changedFiles: [{ filename: 'src/layer0.ts', status: 'modified' }],
    allRepositoryFilePaths: [
      'src/layer0.ts',
      'src/layer1.ts',
      'src/layer2.ts',
      'src/layer3.ts',
    ],
    sourceFiles: [
      { path: 'src/layer0.ts', content: 'export const l0 = 0' },
      { path: 'src/layer1.ts', content: "import { l0 } from './layer0.ts'\nexport const l1 = l0" },
      { path: 'src/layer2.ts', content: "import { l1 } from './layer1.ts'\nexport const l2 = l1" },
      { path: 'src/layer3.ts', content: "import { l2 } from './layer2.ts'\nexport const l3 = l2" },
    ],
  })

  assert.equal(result.analysisSummary.traversalDepthLimit, 2)
  assert.equal(result.analysisSummary.maxDependencyDepth, 2)
  assert.deepEqual(
    result.impactedFiles.map((item) => [item.filename, item.depth]),
    [
      ['src/layer1.ts', 1],
      ['src/layer2.ts', 2],
    ],
  )
  assert.equal(
    result.impactedFiles.some((item) => item.filename === 'src/layer3.ts'),
    false,
  )
  assert.ok(
    result.warnings.some((warning) =>
      warning.includes('Maximum traversal depth (2 hops) reached'),
    ),
  )
})

test('PR #2 scenario: keeps changed files separate from additional impacted files and calculates per-changed-file hops', () => {
  const result = analyzeStaticImpact({
    repository: 'smitabahalkar/changelens',
    pullNumber: 2,
    headSha: 'pr2head',
    changedFiles: [
      {
        filename: 'src/features/analysis/components/PullRequestFiles.tsx',
        status: 'added',
      },
      {
        filename: 'src/features/analysis/components/NewAnalysis.tsx',
        status: 'modified',
      },
    ],
    allRepositoryFilePaths: [
      'src/features/analysis/components/PullRequestFiles.tsx',
      'src/features/analysis/components/NewAnalysis.tsx',
      'src/app/App.tsx',
      'src/main.tsx',
    ],
    sourceFiles: [
      {
        path: 'src/features/analysis/components/PullRequestFiles.tsx',
        content: 'export function PullRequestFiles() { return null }',
      },
      {
        path: 'src/features/analysis/components/NewAnalysis.tsx',
        content:
          "import { PullRequestFiles } from './PullRequestFiles.tsx'\nexport function NewAnalysis() { return <PullRequestFiles /> }",
      },
      {
        path: 'src/app/App.tsx',
        content:
          "import { NewAnalysis } from '../features/analysis/components/NewAnalysis.tsx'\nexport default function App() { return <NewAnalysis /> }",
      },
      {
        path: 'src/main.tsx',
        content: "import App from './app/App.tsx'\nexport const root = App",
      },
    ],
  })

  // Changed files: 2 (NewAnalysis.tsx is NOT double-counted in impactedFiles)
  assert.equal(result.analysisSummary.totalChangedFiles, 2)
  assert.equal(result.analysisSummary.totalImpactedFilesCount, 2)
  assert.deepEqual(
    result.impactedFiles.map((file) => file.filename),
    ['src/app/App.tsx', 'src/main.tsx'],
  )

  // Changed-to-changed relationship is preserved
  assert.equal(result.changedFileDependencies.length, 1)
  assert.deepEqual(result.changedFileDependencies[0].dependencyPath, [
    'src/features/analysis/components/PullRequestFiles.tsx',
    'src/features/analysis/components/NewAnalysis.tsx',
  ])
  assert.equal(result.changedFileDependencies[0].hopCount, 1)

  // App.tsx has 1 hop from NewAnalysis.tsx and 2 hops from PullRequestFiles.tsx
  const appImpacted = result.impactedFiles.find(
    (file) => file.filename === 'src/app/App.tsx',
  )
  assert.ok(appImpacted)
  assert.equal(appImpacted.minDepth, 1)
  assert.equal(appImpacted.maxDepth, 2)
  assert.deepEqual(
    appImpacted.chains.map((chain) => [chain.changedFile, chain.hopCount]),
    [
      ['src/features/analysis/components/NewAnalysis.tsx', 1],
      ['src/features/analysis/components/PullRequestFiles.tsx', 2],
    ],
  )

  // main.tsx has 2 hops from NewAnalysis.tsx and 3 hops from PullRequestFiles.tsx
  const mainImpacted = result.impactedFiles.find(
    (file) => file.filename === 'src/main.tsx',
  )
  assert.ok(mainImpacted)
  assert.equal(mainImpacted.minDepth, 2)
  assert.equal(mainImpacted.maxDepth, 3)
  assert.deepEqual(
    mainImpacted.chains.map((chain) => [chain.changedFile, chain.hopCount]),
    [
      ['src/features/analysis/components/NewAnalysis.tsx', 2],
      ['src/features/analysis/components/PullRequestFiles.tsx', 3],
    ],
  )

  assert.equal(result.analysisSummary.directRelationshipsCount, 2)
  assert.equal(result.analysisSummary.indirectRelationshipsCount, 3)
  assert.equal(result.analysisSummary.totalDependencyRelationships, 3)
})

test('preserves differing hop counts across overlapping chains from multiple changed files', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 17,
    headSha: 'overlap1',
    changedFiles: [
      { filename: 'src/baseA.ts', status: 'modified' },
      { filename: 'src/baseB.ts', status: 'modified' },
    ],
    allRepositoryFilePaths: [
      'src/baseA.ts',
      'src/baseB.ts',
      'src/mid1.ts',
      'src/mid2.ts',
      'src/leaf.ts',
    ],
    sourceFiles: [
      { path: 'src/baseA.ts', content: 'export const a = 1' },
      { path: 'src/baseB.ts', content: 'export const b = 2' },
      { path: 'src/mid1.ts', content: "import { a } from './baseA.ts'\nexport const m1 = a" },
      { path: 'src/mid2.ts', content: "import { m1 } from './mid1.ts'\nexport const m2 = m1" },
      {
        path: 'src/leaf.ts',
        content: [
          "import { b } from './baseB.ts'",
          "import { m2 } from './mid2.ts'",
          'export const leaf = b + m2',
        ].join('\n'),
      },
    ],
  })

  const leaf = result.impactedFiles.find((file) => file.filename === 'src/leaf.ts')
  assert.ok(leaf)
  assert.equal(leaf.minDepth, 1)
  assert.equal(leaf.maxDepth, 3)
  assert.deepEqual(
    leaf.chains.map((c) => ({ from: c.changedFile, hops: c.hopCount })),
    [
      { from: 'src/baseB.ts', hops: 1 },
      { from: 'src/baseA.ts', hops: 3 },
    ],
  )
})

test('handles circular imports between two changed files without duplicating impacted files', () => {
  const result = analyzeStaticImpact({
    repository: 'acme/app',
    pullNumber: 18,
    headSha: 'ccycle1',
    changedFiles: [
      { filename: 'src/changedA.ts', status: 'modified' },
      { filename: 'src/changedB.ts', status: 'modified' },
    ],
    allRepositoryFilePaths: [
      'src/changedA.ts',
      'src/changedB.ts',
      'src/consumer.ts',
    ],
    sourceFiles: [
      { path: 'src/changedA.ts', content: "import { b } from './changedB.ts'\nexport const a = b" },
      { path: 'src/changedB.ts', content: "import { a } from './changedA.ts'\nexport const b = a" },
      { path: 'src/consumer.ts', content: "import { a } from './changedA.ts'\nexport const c = a" },
    ],
  })

  assert.deepEqual(
    result.impactedFiles.map((file) => file.filename),
    ['src/consumer.ts'],
  )
  assert.equal(result.changedFileDependencies.length, 2)
  assert.equal(result.impactedFiles[0].minDepth, 1)
  assert.equal(result.impactedFiles[0].maxDepth, 2)
})
