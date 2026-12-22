import { useState } from 'react'
import { MainLayout } from '../components/layout/MainLayout.tsx'
import type { ScreenId } from '../components/layout/Sidebar.tsx'
import { NewAnalysis } from '../features/analysis/components/NewAnalysis.tsx'
import { Dashboard } from '../features/dashboard/components/Dashboard.tsx'

const PLACEHOLDER_LABELS: Record<
  Exclude<ScreenId, 'dashboard' | 'new-analysis'>,
  string
> = {
  history: 'Analysis History',
  settings: 'Settings',
}

function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard')
  const [hasVisitedNewAnalysis, setHasVisitedNewAnalysis] = useState(false)

  const handleSelectScreen = (screen: ScreenId) => {
    setActiveScreen(screen)
    if (screen === 'new-analysis') {
      setHasVisitedNewAnalysis(true)
    }
  }

  return (
    <MainLayout
      activeScreen={activeScreen}
      onSelectScreen={handleSelectScreen}
    >
      {activeScreen === 'dashboard' && (
        <Dashboard onNewAnalysis={() => handleSelectScreen('new-analysis')} />
      )}

      {activeScreen !== 'dashboard' && activeScreen !== 'new-analysis' && (
        <section className="placeholder-shell" aria-label="ChangeLens workspace">
          <h1 className="placeholder-title">ChangeLens</h1>
          <p className="placeholder-subtitle">
            {PLACEHOLDER_LABELS[activeScreen]}
          </p>
          <p className="form-section-description">Planned for post-MVP.</p>
        </section>
      )}

      {hasVisitedNewAnalysis && (
        <div
          hidden={activeScreen !== 'new-analysis'}
          aria-hidden={activeScreen !== 'new-analysis'}
        >
          <NewAnalysis />
        </div>
      )}
    </MainLayout>
  )
}

export default App
