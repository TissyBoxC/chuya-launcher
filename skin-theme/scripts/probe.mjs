import { chromium } from 'file:///D:/service/%E6%9C%8D%E5%8A%A1%E5%99%A8mods/sproutlancher/launcher/node_modules/playwright/index.mjs'

const base = 'https://chuya.103-79-184-61.sslip.io'
const loginUser = process.env.CHUYA_SKIN_USER
const loginPass = process.env.CHUYA_SKIN_PASS
if (!loginUser || !loginPass) {
  throw new Error('CHUYA_SKIN_USER and CHUYA_SKIN_PASS must be set')
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
const page = await context.newPage()

await page.goto(`${base}/auth/login`, { waitUntil: 'networkidle' })
await page.locator('input[placeholder*="Email"]').fill(loginUser)
await page.locator('input[type="password"]').fill(loginPass)
await page.getByRole('button').filter({ hasText: /登录|登入|Login/ }).first().click()
await page.waitForTimeout(3500)
await page.goto(`${base}/user`, { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)

const styles = await page.evaluate(() => {
  const pick = (selector, props) => {
    const el = document.querySelector(selector)
    if (!el) return { selector, missing: true }
    const cs = getComputedStyle(el)
    return {
      selector,
      text: (el.innerText || '').slice(0, 40),
      ...Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]))
    }
  }
  return [
    pick('#usage-box .info-box.bg-teal', ['background-color', 'background-image', 'color']),
    pick('#usage-box .info-box.bg-maroon', ['background-color', 'background-image']),
    pick('#usage-box .card-footer .btn', ['background', 'background-color', 'color', 'opacity', 'visibility', 'font-size']),
    pick('.ch-auth__body', ['background-color']),
    pick('body', ['background-color', 'font-family'])
  ]
})
console.log(JSON.stringify(styles, null, 2))

await page.goto(`${base}/user/player`, { waitUntil: 'networkidle' })
await page.waitForTimeout(2500)
const preview = await page.evaluate(() => {
  const canvas = document.querySelector('#previewer canvas')
  const black = document.querySelector('#previewer .btn-color.bg-black')
  return {
    canvas: canvas ? getComputedStyle(canvas).backgroundColor : null,
    blackClass: black ? black.className : null,
    clickedFlag: !!document.querySelector('#previewer')
  }
})
console.log('preview', JSON.stringify(preview))

await browser.close()
