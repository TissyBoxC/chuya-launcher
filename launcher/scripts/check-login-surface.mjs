import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

function readArgument(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1 || index + 1 >= process.argv.length) {
    return fallback
  }
  return process.argv[index + 1]
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

const port = Number(readArgument('port', '0'))
const outPath = readArgument('out')
const screenshotPath = readArgument('screenshot')
const timeoutSeconds = Number(readArgument('timeout-seconds', '420'))
const requiredMarkers = ['归巢', '进入初芽', '注册初芽通行证']
const forbiddenTokens = [
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '[::]',
  '[::1]',
  '::1',
  '::ffff:',
  '0x7f000001',
  '2130706433'
]
const startedAt = new Date()
const deadline = Date.now() + Math.max(10, timeoutSeconds) * 1000

if (!Number.isInteger(port) || port <= 0) {
  console.error('Missing or invalid --port')
  process.exit(2)
}
if (!outPath) {
  console.error('Missing --out')
  process.exit(2)
}

function writeResult(result) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8')
  if (result.bodyText) {
    fs.writeFileSync(`${outPath}.body.txt`, result.bodyText, 'utf8')
  }
}

let browser = null
let lastError = null
try {
  while (Date.now() < deadline) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
      break
    } catch (error) {
      lastError = String(error)
      await sleep(1000)
    }
  }
  if (!browser) {
    throw new Error(`Unable to connect to Electron CDP endpoint on port ${port}: ${lastError}`)
  }

  let bodyText = ''
  let pageUrl = ''
  let pageTitle = ''
  let matchedMarkers = []
  while (Date.now() < deadline) {
    const pages = browser.contexts().flatMap((context) => context.pages())
    for (const page of pages) {
      try {
        const candidate = await page.evaluate(() => document.body?.innerText ?? '')
        if (candidate.trim()) {
          bodyText = candidate
          pageUrl = page.url()
          pageTitle = await page.title()
          matchedMarkers = requiredMarkers.filter((marker) => candidate.includes(marker))
          if (matchedMarkers.length > 0) {
            break
          }
        }
      } catch {
        // The renderer can be between navigations; poll again.
      }
    }
    if (matchedMarkers.length > 0) {
      break
    }
    await sleep(1000)
  }

  if (matchedMarkers.length === 0) {
    const result = {
      status: 'FAIL',
      reason: 'login surface was not detected before timeout',
      port,
      requiredMarkers,
      bodyText,
      startedAt: startedAt.toISOString(),
      checkedAt: new Date().toISOString()
    }
    writeResult(result)
    process.exit(1)
  }

  const foundTokens = forbiddenTokens.filter((token) => bodyText.toLowerCase().includes(token.toLowerCase()))
  if (screenshotPath) {
    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true })
    const pages = browser.contexts().flatMap((context) => context.pages())
    const activePage = pages.find((page) => page.url() === pageUrl) ?? pages[0]
    if (activePage) {
      await activePage.screenshot({ path: screenshotPath, fullPage: true })
    }
  }
  const result = {
    status: foundTokens.length === 0 ? 'PASS' : 'FAIL',
    port,
    pageUrl,
    pageTitle,
    matchedMarkers,
    forbiddenTokens,
    foundTokens,
    bodyText,
    screenshot: screenshotPath || null,
    startedAt: startedAt.toISOString(),
    checkedAt: new Date().toISOString()
  }
  writeResult(result)
  process.exit(result.status === 'PASS' ? 0 : 1)
} catch (error) {
  writeResult({
    status: 'FAIL',
    reason: String(error),
    port,
    startedAt: startedAt.toISOString(),
    checkedAt: new Date().toISOString()
  })
  process.exit(1)
}
