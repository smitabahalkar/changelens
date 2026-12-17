import { useId } from 'react'

export type ProjectTypeOption =
  | 'React + TypeScript'
  | 'React + JavaScript'
  | 'TypeScript'
  | 'JavaScript'

export type AnalysisFocusOption =
  | 'Impact and Regression Risks'
  | 'Impact Analysis'
  | 'Regression Risks'
  | 'Test Coverage'

export interface AnalysisConfig {
  projectType: ProjectTypeOption
  analysisFocus: AnalysisFocusOption
}

export interface AnalysisConfigurationProps {
  config: AnalysisConfig
  onChange: (nextConfig: AnalysisConfig) => void
}

const PROJECT_TYPES: readonly ProjectTypeOption[] = [
  'React + TypeScript',
  'React + JavaScript',
  'TypeScript',
  'JavaScript',
]

const ANALYSIS_FOCUSES: readonly AnalysisFocusOption[] = [
  'Impact and Regression Risks',
  'Impact Analysis',
  'Regression Risks',
  'Test Coverage',
]

/**
 * Simple configuration panel for selecting project stack and analysis focus.
 */
export function AnalysisConfiguration({
  config,
  onChange,
}: AnalysisConfigurationProps) {
  const projectTypeId = useId()
  const focusId = useId()

  return (
    <section
      className="panel form-section"
      aria-labelledby="analysis-config-heading"
    >
      <div className="form-section-header">
        <div>
          <h2 id="analysis-config-heading" className="form-section-title">
            Analysis Configuration
          </h2>
          <p className="form-section-description">
            Specify your codebase stack and the primary goal for this review.
          </p>
        </div>
      </div>

      <div className="config-grid">
        <div className="field-group">
          <label htmlFor={projectTypeId} className="field-label">
            Project type
          </label>
          <select
            id={projectTypeId}
            className="form-select"
            value={config.projectType}
            onChange={(event) =>
              onChange({
                ...config,
                projectType: event.target.value as ProjectTypeOption,
              })
            }
          >
            {PROJECT_TYPES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label htmlFor={focusId} className="field-label">
            Analysis focus
          </label>
          <select
            id={focusId}
            className="form-select"
            value={config.analysisFocus}
            onChange={(event) =>
              onChange({
                ...config,
                analysisFocus: event.target.value as AnalysisFocusOption,
              })
            }
          >
            {ANALYSIS_FOCUSES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  )
}
