import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const projectDir = fileURLToPath(new URL('../', import.meta.url))
const jsboxRuntime = fileURLToPath(
  new URL('../src/runtime/jsbox.ts', import.meta.url),
)

export function buildJSBox({ write = true } = {}) {
  return build({
    absWorkingDir: projectDir,
    entryPoints: ['src/index.ts'],
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    target: ['safari14', 'ios14'],
    outfile: 'dist/booru.js',
    write,
    plugins: [
      {
        name: 'jsbox-runtime',
        setup(builder) {
          builder.onResolve({ filter: /^\.\.?\/runtime\/node$/ }, () => ({
            path: jsboxRuntime,
          }))
        },
      },
    ],
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await buildJSBox()
}
