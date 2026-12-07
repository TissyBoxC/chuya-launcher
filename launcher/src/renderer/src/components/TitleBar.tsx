import { motion } from 'framer-motion'
import {
  Home,
  Megaphone,
  Settings,
  UserRound
} from 'lucide-react'
import { useAppStore, type Page } from '../state/appStore'
import { LogoMark } from './LogoMark'
import { ServerStatusPill } from './ServerStatusPill'
import { SkinAvatar } from './SkinAvatar'
import { WindowControls } from './WindowControls'

const NAV_ITEMS: Array<{
  page: Page
  label: string
  code: string
  icon: typeof Home
}> = [
  { page: 'home', label: '主页', code: '01', icon: Home },
  { page: 'announcements', label: '公告', code: '02', icon: Megaphone },
  { page: 'profile', label: '档案', code: '03', icon: UserRound },
  { page: 'settings', label: '设置', code: '04', icon: Settings }
]

export function TitleBar() {
  const page = useAppStore((state) => state.page)
  const setPage = useAppStore((state) => state.setPage)
  const bootstrap = useAppStore((state) => state.bootstrap)
  const session = useAppStore((state) => state.session)
  const serverStatus = useAppStore((state) => state.serverStatus)
  const isMaximized = useAppStore((state) => state.isMaximized)

  return (
    <header
      className="titlebar drag-region"
      onDoubleClick={() => {
        void window.chuya.window.control('toggle-maximize')
      }}
    >
      <button
        className="brand-lockup brand-lockup--titlebar no-drag"
        type="button"
        onClick={() => setPage('home')}
      >
        <LogoMark size={30} />
        <span>
          <strong>{bootstrap?.brand.serverName ?? '初芽'}</strong>
          <em>{bootstrap?.brand.englishName ?? 'SPROUT'}</em>
        </span>
      </button>

      <span className="titlebar__slash" />

      <nav className="main-nav no-drag" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const active = page === item.page
          return (
            <button
              key={item.page}
              className={`main-nav__item ${active ? 'is-active' : ''}`}
              type="button"
              onClick={() => setPage(item.page)}
              aria-current={active ? 'page' : undefined}
            >
              {active && (
                <motion.span
                  className="main-nav__active"
                  layoutId="main-nav-active"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <Icon size={14} strokeWidth={1.7} />
              <span>{item.label}</span>
              <em>{item.code}</em>
            </button>
          )
        })}
      </nav>

      <div className="titlebar__right no-drag">
        <div className="titlebar__server">
          <span className="titlebar__server-address">
            {bootstrap?.server.displayAddress ?? '未配置服务器'}
          </span>
          <ServerStatusPill status={serverStatus} compact />
        </div>

        <button
          className="user-chip"
          type="button"
          onClick={() => setPage('profile')}
          title="查看玩家档案"
        >
          <SkinAvatar
            src={session?.user.skinDataUrl}
            name={session?.user.name ?? '初芽'}
            size={30}
          />
          <span>
            <strong>{session?.user.name ?? '未登录'}</strong>
            <em>{isMaximized ? 'WINDOW · MAX' : 'PRIME MEMBER'}</em>
          </span>
        </button>

        <WindowControls />
      </div>
    </header>
  )
}
