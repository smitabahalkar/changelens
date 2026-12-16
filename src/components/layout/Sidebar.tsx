import type { LucideIcon } from 'lucide-react'
import {
  History,
  LayoutDashboard,
  PlusCircle,
  ScanSearch,
  Settings,
  X,
} from 'lucide-react'

export type ScreenId = 'dashboard' | 'new-analysis' | 'history' | 'settings'

interface NavItem {
  id: ScreenId
  label: string
  icon: LucideIcon
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'new-analysis', label: 'New Analysis', icon: PlusCircle },
  { id: 'history', label: 'Analysis History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export interface SidebarProps {
  activeScreen: ScreenId
  onSelectScreen?: (screen: ScreenId) => void
  isOpen?: boolean
  onClose?: () => void
}

/**
 * Compact dark developer sidebar with ChangeLens brand mark, primary
 * navigation links, and workspace/user footer.
 */
export function Sidebar({
  activeScreen,
  onSelectScreen,
  isOpen = false,
  onClose,
}: SidebarProps) {
  const handleSelect = (screen: ScreenId) => {
    onSelectScreen?.(screen)
    onClose?.()
  }

  return (
    <aside
      className={isOpen ? 'sidebar sidebar--open' : 'sidebar'}
      aria-label="Sidebar navigation"
    >
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">
            <ScanSearch size={16} strokeWidth={2} />
          </span>
          <span className="brand-name">ChangeLens</span>
        </div>

        {onClose && (
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        )}
      </div>

      <nav className="sidebar-nav" aria-label="Primary">
        <ul className="nav-list">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeScreen === id
            return (
              <li key={id}>
                <button
                  type="button"
                  className={isActive ? 'nav-item nav-item--active' : 'nav-item'}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelect(id)}
                >
                  <Icon
                    size={16}
                    strokeWidth={1.85}
                    className="nav-item-icon"
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="sidebar-footer">
        <div className="workspace-user">
          <div className="user-avatar" aria-hidden="true">
            CL
          </div>
          <div className="user-meta">
            <span className="user-name">Developer Workspace</span>
            <span className="workspace-name">changelens-app</span>
          </div>
        </div>
      </div>
    </aside>
  )
}
