import { AnimatePresence, motion } from 'framer-motion'
import { useAppStore } from '../state/appStore'
import { AnnouncementsPage } from '../pages/AnnouncementsPage'
import { HomePage } from '../pages/HomePage'
import { ProfilePage } from '../pages/ProfilePage'
import { SettingsPage } from '../pages/SettingsPage'
import { LaunchOverlay } from './LaunchOverlay'
import { TitleBar } from './TitleBar'

const PAGES = {
  home: HomePage,
  announcements: AnnouncementsPage,
  profile: ProfilePage,
  settings: SettingsPage
}

export function MainShell() {
  const page = useAppStore((state) => state.page)
  const PageComponent = PAGES[page]

  return (
    <div className="app-shell">
      <div className="app-shell__ambient app-shell__ambient--a" />
      <div className="app-shell__ambient app-shell__ambient--b" />
      <TitleBar />
      <main className="app-content">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={page}
            className="page-frame"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            <PageComponent />
          </motion.div>
        </AnimatePresence>
      </main>
      <LaunchOverlay />
    </div>
  )
}
