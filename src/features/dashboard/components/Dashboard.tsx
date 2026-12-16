import { Plus } from 'lucide-react'
import { QuickStart } from './QuickStart.tsx'
import { RecentAnalyses } from './RecentAnalyses.tsx'

export interface DashboardProps {
  onNewAnalysis: () => void
}

/**
 * ChangeLens Dashboard screen with primary action header, quick-start panel,
 * and recent analyses table.
 */
export function Dashboard({ onNewAnalysis }: DashboardProps) {
  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <div className="dashboard-heading-group">
          <h1 className="dashboard-title">Good evening</h1>
          <p className="dashboard-subtitle">
            Understand your code changes before they reach production.
          </p>
        </div>

        <button
          type="button"
          className="btn-primary"
          onClick={onNewAnalysis}
        >
          <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
          <span>New Analysis</span>
        </button>
      </header>

      <QuickStart onStartAnalysis={onNewAnalysis} />
      <RecentAnalyses />
    </div>
  )
}
