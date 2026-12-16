import { useEffect, useState, type ReactNode } from 'react'
import { Menu, ScanSearch } from 'lucide-react'
import { Sidebar, type ScreenId } from './Sidebar.tsx'

export interface MainLayoutProps {
  children: ReactNode
  activeScreen?: ScreenId
  onSelectScreen?: (screen: ScreenId) => void
}

/**
 * Shared application shell with a fixed left sidebar on desktop, responsive
 * mobile drawer, and main content workspace.
 */
export function MainLayout({
  children,
  activeScreen = 'dashboard',
  onSelectScreen,
}: MainLayoutProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  useEffect(() => {
    if (!isMobileMenuOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isMobileMenuOpen])

  return (
    <div className="app-shell">
      {isMobileMenuOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <Sidebar
        activeScreen={activeScreen}
        onSelectScreen={onSelectScreen}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
      />

      <div className="main-workspace">
        <header className="mobile-topbar">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={isMobileMenuOpen}
          >
            <Menu size={18} />
          </button>

          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              <ScanSearch size={16} strokeWidth={2} />
            </span>
            <span className="brand-name">ChangeLens</span>
          </div>
        </header>

        <main className="main-content">{children}</main>
      </div>
    </div>
  )
}
