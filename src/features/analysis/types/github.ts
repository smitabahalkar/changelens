export interface GitHubAccount {
  id: string
  username: string
  displayName: string
  avatarInitials: string
  workspaceLabel: string
}

export interface GitHubRepository {
  id: string
  owner: string
  name: string
  fullName: string
  language: string
  defaultBranch: string
  isPrivate: boolean
}

export type PullRequestStatus = 'open'

export interface PullRequestItem {
  id: string
  repositoryId: string
  number: number
  title: string
  status: PullRequestStatus
  sourceBranch: string
  targetBranch: string
  author: string
  changedFiles: number
  additions: number
  deletions: number
  updatedAt: string
}
