import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildJSBox } from './build-jsbox.mjs'

const source = fileURLToPath(new URL('../jsbox-test/', import.meta.url))
const filename = 'Booru-Device-Tests.box'
const staging = await mkdtemp(join(source, '.build-'))

try {
  for (const entry of ['assets', 'scripts', 'main.js', 'config.json']) {
    await cp(join(source, entry), join(staging, entry), { recursive: true })
  }
  await mkdir(join(staging, 'strings'))
  const { outputFiles } = await buildJSBox({ write: false })
  if (!outputFiles?.[0]) throw new Error('Missing JSBox Booru bundle')
  await writeFile(join(staging, 'scripts/booru.js'), outputFiles[0].contents)

  const archive = join(staging, filename)
  execFileSync(
    'zip',
    [
      '-q',
      '-X',
      '-r',
      archive,
      'main.js',
      'config.json',
      'scripts',
      'assets',
      'strings',
    ],
    {
      cwd: staging,
      stdio: 'inherit',
    },
  )
  await rename(archive, join(source, filename))
  console.log(join(source, filename))
} finally {
  await rm(staging, { force: true, recursive: true })
}
