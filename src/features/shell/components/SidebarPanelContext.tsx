import { createContext, useContext, useState, type ReactNode } from 'react'

const SidebarPanelContext = createContext<{
  open: boolean
  toggle: () => void
} | null>(null)

export function SidebarPanelProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <SidebarPanelContext.Provider value={{ open, toggle: () => setOpen((value) => !value) }}>
      {children}
    </SidebarPanelContext.Provider>
  )
}

export function useSidebarPanel() {
  const value = useContext(SidebarPanelContext)
  if (!value) throw new Error('SidebarPanelProvider is missing')
  return value
}
