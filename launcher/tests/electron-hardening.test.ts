import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const mainSource = readFileSync(
  new URL('../src/main/index.ts', import.meta.url),
  'utf8'
)
const rendererHtml = readFileSync(
  new URL('../src/renderer/index.html', import.meta.url),
  'utf8'
)

describe('Electron navigation and CSP wiring', () => {
  it('guards both main-window navigation and redirects through the shared policy', () => {
    expect(mainSource).toContain("mainWindow.webContents.on('will-navigate'")
    expect(mainSource).toContain("mainWindow.webContents.on('will-redirect'")
    expect(mainSource).toContain('isAllowedMainNavigation(target, mainNavigationPolicy)')
    expect(mainSource).toContain('const rendererUrl = !app.isPackaged')
    expect(mainSource).toContain('devServerUrl: rendererUrl')
    expect(mainSource).toContain('mainWindow.loadURL(rendererUrl)')
    expect(
      mainSource.match(/process\.env\.ELECTRON_RENDERER_URL/g)
    ).toHaveLength(1)
    expect(mainSource).toContain('pathToFileURL(')
    expect(mainSource).not.toContain("url.startsWith('file:')")
  })

  it('does not gate launches on Clark-specific bundle, guard, or plan checks', () => {
    expect(mainSource).not.toContain('verifyServerBundle')
    expect(mainSource).not.toContain('verifyCompanionGuard')
    expect(mainSource).not.toContain('verifyServerLaunchPlan')
    expect(mainSource).not.toContain('clarkMods')
  })

  it('prefers any configured game root that contains versions', () => {
    expect(mainSource).not.toContain("'GAME_ROOT_UNMANAGED'")
    expect(mainSource).not.toContain('isManagedGameRootForApp(')
    expect(mainSource).toContain('const hasVersions = async (candidate: string)')
    expect(mainSource).toContain('if (configured && (await hasVersions(configured)))')
    expect(mainSource).toContain('return { gameRoot: configured }')
    expect(mainSource).toContain('Configured game root has no versions directory')
  })

  it('rescans versions and reconciles the selected version when gameRoot changes', () => {
    expect(mainSource).toContain('let nextVersions = currentVersions')
    expect(mainSource).toContain(
      'nextVersions = resolvedGameRoot'
    )
    expect(mainSource).toContain(
      'reconcileVersionSelection(\n      nextVersions,'
    )
    expect(mainSource).toContain('currentVersions = nextVersions')
    expect(mainSource).toContain('sameResolvedPath(target, currentSettings.gameRoot)')
  })

  it('still requires a skin-site profile and authlib-injector before spawning', () => {
    const profileCheck = mainSource.indexOf('assertSessionProfileUsable(refreshed)')
    const authlibPlan = mainSource.indexOf('authlibPath: getAuthlibInjectorPath()')
    const gameStart = mainSource.indexOf(
      'const running = await gameRunner.start(plan'
    )
    expect(profileCheck).toBeGreaterThan(-1)
    expect(authlibPlan).toBeGreaterThan(-1)
    expect(gameStart).toBeGreaterThan(profileCheck)
    expect(gameStart).toBeGreaterThan(authlibPlan)
    expect(mainSource).toContain('AUTH_REQUIRED')
    expect(mainSource).toContain('MC_PROFILE_REQUIRED')
  })

  it('guards both skin-site navigation and redirects through origin policy', () => {
    expect(mainSource).toContain("authBrowser.webContents.on('will-navigate'")
    expect(mainSource).toContain("authBrowser.webContents.on('will-redirect'")
    expect(mainSource).toContain('isAllowedAuthNavigation(target, allowedOrigins)')
    expect(mainSource).toContain('registrationUrl')
    expect(mainSource).toContain('forgotPasswordUrl')
  })

  it('never ships a hard-coded CSP meta in the renderer source template', () => {
    expect(rendererHtml).not.toContain('Content-Security-Policy')
  })
})

