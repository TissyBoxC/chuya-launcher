import fs from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'file:///D:/service/%E6%9C%8D%E5%8A%A1%E5%99%A8mods/sproutlancher/launcher/node_modules/playwright/index.mjs'

const base = process.env.CHUYA_SKIN_URL || 'https://chuya.103-79-184-61.sslip.io'
const out = path.resolve(
  process.env.CHUYA_CAPTURE_DIR || 'skin-theme/audit/baseline'
)
const user = process.env.CHUYA_SKIN_USER
const pass = process.env.CHUYA_SKIN_PASS
if (!user || !pass) {
  throw new Error('CHUYA_SKIN_USER and CHUYA_SKIN_PASS must be set')
}

await fs.mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN'
})
const page = await context.newPage()

async function capture(name, url, { fullPage = true } = {}) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 })
  await page.waitForTimeout(1200)
  if (fullPage) {
    await page.evaluate(async () => {
      const height = document.body.scrollHeight
      const step = Math.max(300, Math.floor(window.innerHeight * 0.7))
      for (let y = 0; y < height; y += step) {
        window.scrollTo(0, y)
        await new Promise((resolve) => setTimeout(resolve, 120))
      }
      document.querySelectorAll('.ch-reveal').forEach((el) => el.classList.add('is-visible'))
      window.scrollTo(0, document.body.scrollHeight)
      await new Promise((resolve) => setTimeout(resolve, 900))
      window.scrollTo(0, 0)
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
  }
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage })
  await fs.writeFile(
    path.join(out, `${name}.html`),
    await page.content(),
    'utf8'
  )
  const bodyText = await page.evaluate(() => document.body?.innerText ?? '')
  await fs.writeFile(path.join(out, `${name}.txt`), bodyText, 'utf8')
  console.log(`${name}: ${page.url()}`)
}

await capture('login', `${base}/auth/login`)
await capture('register', `${base}/auth/register`)
await capture('home', `${base}/`)

await page.goto(`${base}/auth/login`, { waitUntil: 'networkidle' })
const inputs = await page.evaluate(() =>
  Array.from(document.querySelectorAll('input')).map((input) => ({
    name: input.name,
    type: input.type,
    id: input.id,
    placeholder: input.placeholder
  }))
)
console.log('inputs', JSON.stringify(inputs))

await page.locator('input[placeholder*="Email"]').fill(user)
await page.locator('input[type="password"]').fill(pass)
await page.getByRole('button').filter({ hasText: /登录|登入|Login/ }).first().click()
await page.waitForTimeout(4000)
console.log('after login url', page.url())

await capture('user-dashboard', `${base}/user`)
await capture('user-profile', `${base}/user/profile`)
await capture('user-player', `${base}/user/player`)
await capture('user-closet', `${base}/user/closet`)
await capture('skinlib', `${base}/skinlib`)
await capture('skinlib-upload', `${base}/skinlib/upload`)

await fs.writeFile(
  path.join(out, 'cookies.json'),
  JSON.stringify(await context.cookies(), null, 2),
  'utf8'
)
await browser.close()
