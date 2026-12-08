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

  it('verifies the companion guard immediately before spawning Minecraft', () => {
    const guardCall = mainSource.indexOf('await verifyCompanionGuard(')
    const guardArguments = mainSource.slice(guardCall, guardCall + 260)
    const gameStart = mainSource.indexOf('const running = await gameRunner.start(plan')
    expect(guardCall).toBeGreaterThan(-1)
    expect(guardArguments).toContain('currentSettings.gameRoot')
    expect(guardArguments).toContain('getResourceRoot()')
    expect(guardArguments).toContain('requestedVersionId')
    expect(gameStart).toBeGreaterThan(guardCall)
  })

  it('verifies bundle, guard and NeoForge plan in order before spawning', () => {
    const bundleCall = mainSource.indexOf('await verifyServerBundle(')
    const guardCall = mainSource.indexOf('await verifyCompanionGuard(')
    const planCall = mainSource.indexOf(
      'verifyServerLaunchPlan(plan.summary, bundle.payload.clarkMods)'
    )
    const gameStart = mainSource.indexOf(
      'const running = await gameRunner.start(plan'
    )
    expect(bundleCall).toBeGreaterThan(-1)
    expect(guardCall).toBeGreaterThan(bundleCall)
    expect(planCall).toBeGreaterThan(guardCall)
    expect(gameStart).toBeGreaterThan(planCall)
  })

  it('enforces managed game roots in packaged mode', () => {
    expect(mainSource).toContain("'GAME_ROOT_UNMANAGED'")
    expect(mainSource).toContain('isManagedGameRootForApp(')
    expect(mainSource).toContain('isManagedGameRoot(')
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

