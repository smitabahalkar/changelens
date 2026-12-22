import type { GitHubAccount } from '../types/github.ts'

export const MOCK_GITHUB_ACCOUNTS: readonly GitHubAccount[] = [
  {
    id: 'acc-1',
    username: 'smitabahalkar',
    displayName: 'GitHub App Installation',
    avatarInitials: 'GH',
    workspaceLabel: 'backend-app',
  },
  {
    id: 'acc-2',
    username: 'alex-rivera',
    displayName: 'Alex Rivera',
    avatarInitials: 'AR',
    workspaceLabel: 'changelens-org',
  },
]
