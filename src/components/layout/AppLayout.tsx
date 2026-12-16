import { useEffect, useState, type ReactNode } from 'react'
import { Menu, ScanSearch } from 'lucide-react'
import { Sidebar, type NavItemId } from './Sidebar.tsx'
import '../../styles/App.css'

export interface AppLayoutProps {
  children: ReactNode
  activeNav?: NavItemId
  onSelectNav?: (id: NavItemId) => void
}

/**
 * Shared responsive application shell with a persistent sidebar on desktop
 * and a collapsible drawer on mobile viewports.
 */
export function AppLayout({
  children,
  activeNav = 'dashboard',
  onSelectNav,
}: AppLayoutProps) {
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
        activeNav={activeNav}
        onSelectNav={onSelectNav}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
      />

      <div className="app-workspace">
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

        <main className="app-main">{children}</main>
      </div>
    </div>
  )
}
