import { ArrowRight, GitCompare } from 'lucide-react'

export interface QuickStartProps {
  onStartAnalysis: () => void
}

/**
 * Compact quick-start panel inviting developers to submit a Git diff
 * and source files for impact analysis.
 */
export function QuickStart({ onStartAnalysis }: QuickStartProps) {
  return (
    <section className="panel quick-start" aria-labelledby="quick-start-heading">
      <div className="quick-start-body">
        <div className="quick-start-icon" aria-hidden="true">
          <GitCompare size={18} strokeWidth={1.85} />
        </div>
        <div className="quick-start-copy">
          <h2 id="quick-start-heading" className="quick-start-title">
            Analyze your latest code changes
          </h2>
          <p className="quick-start-description">
            Select a connected GitHub repository and open pull request to trace
            downstream code impact, behavioral risks, and recommended regression
            tests before merging.
          </p>
        </div>
      </div>

      <button
        type="button"
        className="btn-secondary quick-start-action"
        onClick={onStartAnalysis}
      >
        <span>Start analysis</span>
        <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
      </button>
    </section>
  )
}
