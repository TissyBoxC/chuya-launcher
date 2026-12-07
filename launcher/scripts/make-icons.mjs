import { mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pngToIco from 'png-to-ico'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'resources', 'brand', 'app-icon.png')
const outputDirectory = path.join(root, 'build')
const output = path.join(outputDirectory, 'icon.ico')

await stat(source)
await mkdir(outputDirectory, { recursive: true })
const icon = await pngToIco(source)
await writeFile(output, icon)

console.log(`[icons] source: ${source}`)
console.log(`[icons] output: ${output} (${icon.byteLength} bytes)`)
