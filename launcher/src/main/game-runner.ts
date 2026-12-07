import { spawn, type ChildProcess } from 'node:child_process'
import { appendFile } from 'node:fs/promises'
import { AppError } from './errors'
import type { LaunchPlan } from './launch-plan'
import { appendGameLog, createGameLog, redact } from './logger'

export interface RunningGame {
  child: ChildProcess
  pid: number
  logPath: string
  plan: LaunchPlan
}

export class GameRunner {
  private child: ChildProcess | null = null
  private logPath: string | null = null

  isRunning(): boolean {
    return Boolean(this.child && this.child.exitCode === null && !this.child.killed)
  }

  getPid(): number | null {
    return this.child?.pid ?? null
  }

  getLogPath(): string | null {
    return this.logPath
  }

  async start(
    plan: LaunchPlan,
    onExit: (code: number | null, signal: NodeJS.Signals | null) => void
  ): Promise<RunningGame> {
    if (this.isRunning()) {
      throw new AppError('GAME_ALREADY_RUNNING', 'Minecraft 已经在运行。')
    }

    const logPath = await createGameLog(plan.summary.versionId)
    this.logPath = logPath
    await appendFile(
      logPath,
      [
        `[Chuya Launcher] ${new Date().toISOString()}`,
        `Version: ${plan.summary.versionId} (${plan.summary.mcVersion} / ${plan.summary.loader})`,
        `Game directory: ${plan.gameDir}`,
        `Command: ${plan.commandPreview}`,
        ''
      ].join('\n'),
      'utf8'
    )

    const childEnvironment = { ...process.env }
    delete childEnvironment.JAVA_TOOL_OPTIONS
    delete childEnvironment._JAVA_OPTIONS
    delete childEnvironment.JDK_JAVA_OPTIONS
    delete childEnvironment.JAVA_OPTIONS

    const child = spawn(plan.javaPath, plan.args, {
      cwd: plan.gameDir,
      env: childEnvironment,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    this.child = child

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      void appendGameLog(logPath, chunk)
    })
    child.stderr?.on('data', (chunk: string) => {
      void appendGameLog(logPath, chunk)
    })
    child.on('exit', (code, signal) => {
      this.child = null
      void appendGameLog(
        logPath,
        `\n[Chuya Launcher] Game process exited: code=${String(code)} signal=${String(signal)}\n`
      )
      onExit(code, signal)
    })

    await new Promise<void>((resolve, reject) => {
      const onSpawn = (): void => {
        cleanup()
        resolve()
      }
      const onError = (error: Error): void => {
        cleanup()
        this.child = null
        reject(
          new AppError(
            'GAME_SPAWN_FAILED',
            `无法启动 Java 进程：${redact(error.message)}`
          )
        )
      }
      const cleanup = (): void => {
        child.off('spawn', onSpawn)
        child.off('error', onError)
      }
      child.once('spawn', onSpawn)
      child.once('error', onError)
    })

    if (!child.pid) {
      throw new AppError('GAME_SPAWN_FAILED', 'Java 进程启动后没有返回进程号。')
    }

    return {
      child,
      pid: child.pid,
      logPath,
      plan
    }
  }

  stop(): void {
    if (this.isRunning()) {
      this.child?.kill()
    }
  }
}
