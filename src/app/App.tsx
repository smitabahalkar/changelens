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

  const renderScreen = () => {
    if (activeScreen === 'dashboard') {
      return (
        <Dashboard onNewAnalysis={() => setActiveScreen('new-analysis')} />
      )
    }

    if (activeScreen === 'new-analysis') {
      return <NewAnalysis />
    }

    return (
      <section className="placeholder-shell" aria-label="ChangeLens workspace">
        <h1 className="placeholder-title">ChangeLens</h1>
        <p className="placeholder-subtitle">
          {PLACEHOLDER_LABELS[activeScreen]}
        </p>
      </section>
    )
  }

  return (
    <MainLayout activeScreen={activeScreen} onSelectScreen={setActiveScreen}>
      {renderScreen()}
    </MainLayout>
  )
}

export default App
