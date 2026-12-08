import fs from 'node:fs'
import path from 'node:path'
import { _electron as electron } from 'playwright'

function readArgument(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1 || index + 1 >= process.argv.length) return fallback
  return process.argv[index + 1]
}

const executablePath = readArgument('exe')
const userData = readArgument('user-data')
const username = readArgument('username')
const password = readArgument('password')
const outPath = readArgument('out')
const evidenceDir = readArgument('evidence')

if (!executablePath || !userData || !username || !password || !outPath) {
  console.error('Missing required arguments')
  process.exit(2)
}

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.mkdirSync(evidenceDir, { recursive: true })

const result = {
  status: 'FAIL',
  startedAt: new Date().toISOString(),
  executablePath,
  userData,
  steps: []
}

function record(name, ok, evidence) {
  result.steps.push({ name, ok, evidence, at: new Date().toISOString() })
  if (!ok) throw new Error(`${name}: ${evidence}`)
}

async function launch() {
  return electron.launch({
    executablePath,
    args: [`--user-data-dir=${userData}`],
    env: { ...process.env }
  })
}

async function bodyText(page) {
  return page.evaluate(() => document.body?.innerText ?? '')
}

let app = null
try {
  app = await launch()
  let page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByText('归巢', { exact: false }).first().waitFor({ timeout: 300000 })
  record('first-launch-login-page', true, '归巢 login surface visible')

  await page.locator('#login-username').fill(username)
  await page.locator('#login-password').fill(password)
  await page.getByRole('button', { name: /进入初芽/ }).click()
  await page.getByText('启动初芽', { exact: false }).first().waitFor({ timeout: 90000 })

  const firstBody = await bodyText(page)
  record(
    'real-account-login',
    firstBody.includes('启动初芽') && !firstBody.includes('输入邮箱或用户名'),
    'main surface reached after real Blessing Skin login'
  )
  result.firstHomeScreenshot = path.join(evidenceDir, 'first-login-home.png')
  await page.screenshot({ path: result.firstHomeScreenshot, fullPage: false })

  const sessionPath = path.join(userData, 'session.bin')
  record(
    'session-file-persisted',
    fs.existsSync(sessionPath) && fs.statSync(sessionPath).size > 0,
    `${sessionPath} bytes=${fs.existsSync(sessionPath) ? fs.statSync(sessionPath).size : 0}`
  )
  result.sessionFile = sessionPath
  result.sessionBytes = fs.statSync(sessionPath).size

  await app.close()
  app = null
  record('first-close', true, 'Electron app closed cleanly')

  await new Promise((resolve) => setTimeout(resolve, 2500))
  app = await launch()
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByText('启动初芽', { exact: false }).first().waitFor({ timeout: 180000 })
  const secondBody = await bodyText(page)
  record(
    'auto-login-after-restart',
    secondBody.includes('启动初芽') && !secondBody.includes('输入邮箱或用户名'),
    'main surface reached on second launch without entering credentials'
  )
  result.secondHomeScreenshot = path.join(evidenceDir, 'second-launch-auto-login.png')
  await page.screenshot({ path: result.secondHomeScreenshot, fullPage: false })
  result.secondLaunchBodyExcerpt = secondBody.slice(0, 800)

  await app.close()
  app = null
  record('second-close', true, 'Electron app closed cleanly')
  result.status = 'PASS'
} catch (error) {
  result.error = error instanceof Error ? error.stack || error.message : String(error)
} finally {
  if (app) {
    try {
      await app.close()
    } catch {}
  }
  result.finishedAt = new Date().toISOString()
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8')
  console.log(JSON.stringify({ status: result.status, outPath }, null, 2))
}
