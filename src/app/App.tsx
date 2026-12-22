import { useState } from 'react'
import { MainLayout } from '../components/layout/MainLayout.tsx'
import type { ScreenId } from '../components/layout/Sidebar.tsx'
import { NewAnalysis } from '../features/analysis/components/NewAnalysis.tsx'
import {
  deleteAnalysisHistoryRecord,
  loadAnalysisHistory,
  saveAnalysisHistoryRecord,
  type SaveAnalysisInput,
  type SavedAnalysisRecord,
} from '../features/analysis/services/analysisHistory.ts'
import { Dashboard } from '../features/dashboard/components/Dashboard.tsx'
import { AnalysisHistory } from '../features/history/components/AnalysisHistory.tsx'
import { Settings } from '../features/settings/components/Settings.tsx'

function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard')
  const [hasVisitedNewAnalysis, setHasVisitedNewAnalysis] = useState(false)
  const [historyRecords, setHistoryRecords] = useState<SavedAnalysisRecord[]>(
    () => loadAnalysisHistory(),
  )
  const [selectedHistoryRecordId, setSelectedHistoryRecordId] = useState<
    string | null
  >(null)
  const [historyStorageWarning, setHistoryStorageWarning] = useState<
    string | null
  >(null)

  const handleSelectScreen = (screen: ScreenId) => {
    setActiveScreen(screen)
    if (screen === 'new-analysis') {
      setHasVisitedNewAnalysis(true)
    }
    if (screen === 'history') {
      setSelectedHistoryRecordId(null)
    }
  }

  const handleOpenSavedAnalysis = (recordId: string) => {
    setSelectedHistoryRecordId(recordId)
    setActiveScreen('history')
  }

  const handleAnalysisCompleted = (input: SaveAnalysisInput) => {
    const { records, persisted } = saveAnalysisHistoryRecord(input)
    setHistoryRecords(records)
    setHistoryStorageWarning(
      persisted
        ? null
        : 'Browser storage is unavailable or full. This analysis is kept for the current session only.',
    )
  }

  const handleDeleteHistoryRecord = (recordId: string) => {
    const { records, persisted } = deleteAnalysisHistoryRecord(recordId)
    setHistoryRecords(records)
    if (selectedHistoryRecordId === recordId) {
      setSelectedHistoryRecordId(null)
    }
    if (!persisted) {
      setHistoryStorageWarning(
        'Unable to update browser storage. Deletion applies to the current session only.',
      )
    }
  }

  return (
    <MainLayout
      activeScreen={activeScreen}
      onSelectScreen={handleSelectScreen}
    >
      {activeScreen === 'dashboard' && (
        <Dashboard
          recentAnalyses={historyRecords}
          onOpenAnalysis={handleOpenSavedAnalysis}
          onNewAnalysis={() => handleSelectScreen('new-analysis')}
        />
      )}

      {activeScreen === 'history' && (
        <AnalysisHistory
          records={historyRecords}
          selectedRecordId={selectedHistoryRecordId}
          onSelectRecord={setSelectedHistoryRecordId}
          onDeleteRecord={handleDeleteHistoryRecord}
          onNewAnalysis={() => handleSelectScreen('new-analysis')}
          storageWarning={historyStorageWarning}
        />
      )}

      {activeScreen === 'settings' && <Settings />}

      {hasVisitedNewAnalysis && (
        <div
          hidden={activeScreen !== 'new-analysis'}
          aria-hidden={activeScreen !== 'new-analysis'}
        >
          <NewAnalysis onAnalysisCompleted={handleAnalysisCompleted} />
        </div>
      )}
    </MainLayout>
  )
}

export default App
