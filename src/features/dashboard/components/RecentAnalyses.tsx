export type AnalysisStatus = 'Review needed' | 'Low risk'

interface AnalysisRow {
  id: string
  name: string
  changedFiles: number
  status: AnalysisStatus
  date: string
}

const RECENT_ANALYSES: readonly AnalysisRow[] = [
  {
    id: 'cart-price-calculation',
    name: 'Cart price calculation',
    changedFiles: 4,
    status: 'Review needed',
    date: 'Today',
  },
  {
    id: 'user-profile-update',
    name: 'User profile update',
    changedFiles: 3,
    status: 'Low risk',
    date: 'Yesterday',
  },
  {
    id: 'authentication-flow',
    name: 'Authentication flow',
    changedFiles: 6,
    status: 'Review needed',
    date: 'Dec 12',
  },
  {
    id: 'product-filtering',
    name: 'Product filtering',
    changedFiles: 2,
    status: 'Low risk',
    date: 'Dec 11',
  },
]

const STATUS_CLASS: Record<AnalysisStatus, string> = {
  'Review needed': 'status-badge status-badge--warning',
  'Low risk': 'status-badge status-badge--success',
}

/**
 * Compact table displaying recent change-impact analyses with risk statuses.
 */
export function RecentAnalyses() {
  return (
    <section
      className="recent-analyses"
      aria-labelledby="recent-analyses-heading"
    >
      <div className="section-header">
        <h2 id="recent-analyses-heading" className="section-title">
          Recent Analyses
        </h2>
      </div>

      <div className="panel table-panel">
        <div className="table-scroll">
          <table className="analyses-table">
            <thead>
              <tr>
                <th scope="col">Analysis name</th>
                <th scope="col" className="col-numeric">
                  Changed files
                </th>
                <th scope="col">Status</th>
                <th scope="col" className="col-date">
                  Date
                </th>
              </tr>
            </thead>
            <tbody>
              {RECENT_ANALYSES.map((row) => (
                <tr key={row.id}>
                  <td className="cell-name">{row.name}</td>
                  <td className="cell-files">{row.changedFiles}</td>
                  <td>
                    <span className={STATUS_CLASS[row.status]}>
                      <span className="status-dot" aria-hidden="true" />
                      {row.status}
                    </span>
                  </td>
                  <td className="cell-date">{row.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
