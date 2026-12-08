import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'file:///D:/service/%E6%9C%8D%E5%8A%A1%E5%99%A8mods/sproutlancher/launcher/node_modules/playwright/index.mjs'

const base = 'https://chuya.103-79-184-61.sslip.io'
const out = path.resolve('skin-theme/audit/desktop')
const loginUser = process.env.CHUYA_SKIN_USER
const loginPass = process.env.CHUYA_SKIN_PASS
if (!loginUser || !loginPass) {
  throw new Error('CHUYA_SKIN_USER and CHUYA_SKIN_PASS must be set')
}
await fs.mkdir(out, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []

function wire(page, name) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push({ page: name, type: 'console', text: msg.text() })
  })
  page.on('pageerror', (error) => errors.push({ page: name, type: 'pageerror', text: error.message }))
}

async function scrollThrough(page) {
  await page.evaluate(async () => {
    const height = document.body.scrollHeight
    const step = Math.max(300, Math.floor(window.innerHeight * 0.68))
    for (let y = 0; y < height; y += step) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 110))
    }
    document.querySelectorAll('.ch-reveal').forEach((el) => el.classList.add('is-visible'))
    window.scrollTo(0, 0)
    await new Promise((resolve) => setTimeout(resolve, 900))
  })
}

async function capture(page, name, { fullPage = true } = {}) {
  await page.waitForTimeout(900)
  if (fullPage) await scrollThrough(page)
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage })
  const metrics = await page.evaluate(() => ({
    url: location.pathname,
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    height: document.body.scrollHeight,
    title: document.title,
    h1: document.querySelector('h1')?.innerText ?? null,
    missingAlt: Array.from(document.images).filter((img) => !img.hasAttribute('alt')).length,
    emptyButtons: Array.from(document.querySelectorAll('button')).filter(
      (btn) => !(btn.innerText || '').trim() && !btn.getAttribute('aria-label') && !btn.querySelector('i')
    ).length
  }))
  console.log(name, JSON.stringify(metrics))
  return metrics
}

const report = { pages: {}, checks: {}, consoleErrors: errors }

/* Public pages */
const publicContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
const publicPage = await publicContext.newPage()
wire(publicPage, 'public')

for (const [name, route] of [
  ['home', '/'],
  ['login', '/auth/login'],
  ['register', '/auth/register'],
  ['forgot', '/auth/forgot']
]) {
  await publicPage.goto(`${base}${route}`, { waitUntil: 'networkidle' })
  report.pages[name] = await capture(publicPage, name)
}

await publicPage.goto(`${base}/auth/login`, { waitUntil: 'networkidle' })
report.checks.loginCard = await publicPage.evaluate(() => {
  const el = document.querySelector('.ch-auth__card')
  const body = document.querySelector('.ch-auth__body')
  if (!el || !body) return null
  const rect = el.getBoundingClientRect()
  return {
    bodyBackground: getComputedStyle(body).backgroundColor,
    cardWidth: rect.width,
    cardHeight: rect.height,
    cardTop: rect.top
  }
})

try {
  await publicPage.goto(`${base}/a-path-that-does-not-exist`, { waitUntil: 'networkidle', timeout: 30000 })
} catch (error) {
  console.log('404 navigation:', error.message.split('\n')[0])
}
report.pages['not-found'] = await capture(publicPage, 'not-found')

await publicContext.close()

/* Signed-in pages */
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
const page = await context.newPage()
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push({ page: 'session', type: 'console', text: msg.text() })
})
page.on('pageerror', (error) => errors.push({ page: 'session', type: 'pageerror', text: error.message }))

await page.goto(`${base}/auth/login`, { waitUntil: 'networkidle' })
await page.locator('input[placeholder*="Email"]').fill(loginUser)
await page.locator('input[type="password"]').fill(loginPass)
await page.getByRole('button').filter({ hasText: /登录|登入|Login/ }).first().click()
await page.waitForTimeout(3500)

for (const [name, route] of [
  ['user-dashboard', '/user'],
  ['user-profile', '/user/profile'],
  ['user-player', '/user/player'],
  ['user-closet', '/user/closet'],
  ['skinlib', '/skinlib'],
  ['skinlib-upload', '/skinlib/upload'],
  ['admin', '/admin'],
  ['admin-users', '/admin/users'],
  ['admin-options', '/admin/options']
]) {
  await page.goto(`${base}${route}`, { waitUntil: 'networkidle' })
  report.pages[name] = await capture(page, name)
}

await page.goto(`${base}/user`, { waitUntil: 'networkidle' })
await page.waitForTimeout(1800)
report.checks.dragButton = await page.evaluate(() => {
  const el = document.querySelector('#ygg-dnd-button')
  if (!el) return { exists: false }
  const rect = el.getBoundingClientRect()
  const transfer = new DataTransfer()
  el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  const payload = {}
  for (const type of transfer.types) payload[type] = transfer.getData(type)
  return {
    exists: true,
    draggable: el.getAttribute('draggable'),
    clipboardText: el.getAttribute('data-clipboard-text'),
    visible: rect.width > 0 && rect.height > 0,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    dragPayload: payload
  }
})

report.checks.dashboardSurfaces = await page.evaluate(() => {
  const info = document.querySelector('#usage-box .info-box.bg-teal')
  const card = document.querySelector('#usage-box .card')
  return {
    infoBackground: info ? getComputedStyle(info).backgroundColor : null,
    cardBackground: card ? getComputedStyle(card).backgroundColor : null,
    bodyBackground: getComputedStyle(document.body).backgroundColor
  }
})

await page.goto(`${base}/user/player`, { waitUntil: 'networkidle' })
await page.waitForTimeout(2200)
report.checks.previewer = await page.evaluate(() => {
  const canvas = document.querySelector('#previewer canvas')
  return canvas ? { background: getComputedStyle(canvas).backgroundColor, width: canvas.width, height: canvas.height } : null
})

report.checks.horizontalOverflow = Object.entries(report.pages)
  .filter(([, value]) => value.scrollWidth > value.width + 1)
  .map(([name, value]) => ({ name, width: value.width, scrollWidth: value.scrollWidth }))

await fs.writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
await context.close()
await browser.close()
