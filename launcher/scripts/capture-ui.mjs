import { spawn } from 'node:child_process'
import { access, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electronPath from 'electron'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputDirectory = path.join(root, 'test-results')
const mainEntry = path.join(root, 'out', 'main', 'index.js')
const minecraftPath =
  process.env.CHUYA_MINECRAFT_PATH ??
  'D:\\service\\服务器mods\\Clark\\.minecraft'

await access(mainEntry).catch(() => {
  throw new Error(
    `Renderer build is missing: ${mainEntry}. Run "npm run build" before "npm run screenshots".`
  )
})

await mkdir(outputDirectory, { recursive: true })

function runCapture(name, environment, delay) {
  return new Promise((resolve, reject) => {
    const target = path.join(outputDirectory, `${name}.png`)
    const userData = path.join(outputDirectory, `profile-${name}`)
    const child = spawn(
      electronPath,
      ['.', '--disable-gpu', `--user-data-dir=${userData}`],
      {
        cwd: root,
        windowsHide: true,
        env: {
          ...process.env,
          CHUYA_DEMO: '1',
          CHUYA_MINECRAFT_PATH: minecraftPath,
          CHUYA_CAPTURE_PATH: target,
          CHUYA_CAPTURE_DELAY: String(delay),
          ...environment
        },
        stdio: ['ignore', 'pipe', 'pipe']
      }
    )

    let stdout = ''
    let stderr = ''
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk
    })

    const timeout = setTimeout(() => {
      child.kill()
      reject(new Error(`[screenshots] ${name} timed out after 45 seconds.`))
    }, 45_000)

    child.on('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })

    child.on('exit', async (code, signal) => {
      clearTimeout(timeout)
      if (code !== 0 && !signal) {
        reject(
          new Error(
            `[screenshots] ${name} exited with code ${code}.\n${stdout}\n${stderr}`
          )
        )
        return
      }
      try {
        const info = await stat(target)
        if (info.size < 10_000) {
          throw new Error('Screenshot is unexpectedly small.')
        }
        console.log(
          `[screenshots] ${name}: ${target} (${info.size} bytes, exit=${String(code)})`
        )
        resolve(target)
      } catch (error) {
        reject(
          new Error(
            `[screenshots] ${name} did not produce ${target}: ${String(error)}\n${stdout}\n${stderr}`
          )
        )
      }
    })
  })
}

await runCapture('login', {}, 7_000)
await runCapture('home', { CHUYA_DEMO_AUTOLOGIN: '1' }, 7_500)

console.log('[screenshots] UI captures completed.')
