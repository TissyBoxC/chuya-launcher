import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'file:///D:/service/%E6%9C%8D%E5%8A%A1%E5%99%A8mods/sproutlancher/launcher/node_modules/playwright/index.mjs'

const base = 'https://chuya.103-79-184-61.sslip.io'
const out = path.resolve('skin-theme/audit/mobile')
const loginUser = process.env.CHUYA_SKIN_USER
const loginPass = process.env.CHUYA_SKIN_PASS
if (!loginUser || !loginPass) {
  throw new Error('CHUYA_SKIN_USER and CHUYA_SKIN_PASS must be set')
}
await fs.mkdir(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN'
})
const page = await context.newPage()
const consoleErrors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text())
})
page.on('pageerror', (error) => consoleErrors.push(`PAGEERROR ${error.message}`))

async function shot(name) {
  await page.waitForTimeout(900)
  await page.evaluate(async () => {
    const height = document.body.scrollHeight
    const step = Math.max(240, Math.floor(window.innerHeight * 0.65))
    for (let y = 0; y < height; y += step) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 90))
    }
    document.querySelectorAll('.ch-reveal').forEach((el) => el.classList.add('is-visible'))
    window.scrollTo(0, 0)
    await new Promise((resolve) => setTimeout(resolve, 800))
  })
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true })
  const metrics = await page.evaluate(() => ({
    url: location.pathname,
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    height: document.body.scrollHeight,
    title: document.title
  }))
  console.log(name, JSON.stringify(metrics))
  return metrics
}

const report = { pages: {}, consoleErrors, checks: {} }

await page.goto(`${base}/auth/login`, { waitUntil: 'networkidle' })
report.pages.login = await shot('login')

const publicContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN'
})
const publicPage = await publicContext.newPage()
await publicPage.goto(`${base}/auth/register`, { waitUntil: 'networkidle' })
await publicPage.waitForTimeout(900)
await publicPage.screenshot({ path: path.join(out, 'register.png'), fullPage: true })
console.log('register(public)', await publicPage.title())
await publicContext.close()

await page.locator('input[placeholder*="Email"]').fill(loginUser)
await page.locator('input[type="password"]').fill(loginPass)
await page.getByRole('button').filter({ hasText: /登录|登入|Login/ }).first().click()
await page.waitForTimeout(3500)

await page.goto(`${base}/`, { waitUntil: 'networkidle' })
report.pages.home = await shot('home')
await page.locator('.ch-nav__toggle').first().click()
await page.waitForTimeout(400)
report.pages.homeNav = await shot('home-nav-open')
await page.keyboard.press('Escape')

await page.goto(`${base}/user`, { waitUntil: 'networkidle' })
report.pages.dashboard = await shot('user-dashboard')

report.checks.dragButton = await page.evaluate(() => {
  const el = document.querySelector('#ygg-dnd-button')
  if (!el) return { exists: false }
  const rect = el.getBoundingClientRect()
  return {
    exists: true,
    draggable: el.getAttribute('draggable'),
    clipboardText: el.getAttribute('data-clipboard-text'),
    visible: rect.width > 0 && rect.height > 0,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  }
})

await page.locator('.ch-topbar__toggle').first().click()
await page.waitForTimeout(400)
report.pages.dashboardNav = await shot('user-dashboard-nav-open')
await page.keyboard.press('Escape')

for (const [name, route] of [
  ['user-player', '/user/player'],
  ['user-closet', '/user/closet'],
  ['user-profile', '/user/profile'],
  ['skinlib', '/skinlib'],
  ['skinlib-upload', '/skinlib/upload'],
  ['admin', '/admin'],
  ['admin-users', '/admin/users'],
  ['not-found', '/definitely-missing-page']
]) {
  await page.goto(`${base}${route}`, { waitUntil: 'networkidle' }).catch(() => {})
  report.pages[name] = await shot(name)
}

report.checks.horizontalOverflow = Object.entries(report.pages)
  .filter(([, value]) => value.scrollWidth > value.width + 1)
  .map(([name, value]) => ({ name, width: value.width, scrollWidth: value.scrollWidth }))

report.checks.dashboardColumns = await page.evaluate(() => {
  const el = document.querySelector('#usage-box')
  return el ? { innerWidth, rect: el.getBoundingClientRect().width } : null
})

await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
await browser.close()
