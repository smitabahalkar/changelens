import { useState } from 'react'
import { AppLayout } from '../components/layout/AppLayout.tsx'
import type { NavItemId } from '../components/layout/Sidebar.tsx'

function App() {
  const [activeNav, setActiveNav] = useState<NavItemId>('dashboard')

  return (
    <AppLayout activeNav={activeNav} onSelectNav={setActiveNav}>
      <section className="welcome-container">
        <h1 className="welcome-heading">Welcome to ChangeLens</h1>
        <p className="welcome-subtext">
          Select a section from the sidebar to begin analyzing code changes.
        </p>
      </section>
    </AppLayout>
  )
}

export default App
