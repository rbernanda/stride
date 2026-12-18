import { build } from 'esbuild'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'

const WEB_OUT_DIR = 'dist/web'
const LOCAL_CLIENT_DIR = 'dist/client'

const { metafile } = await build({
  metafile: true,
  entryPoints: {
    app: 'src/client/app.ts',
    music: 'src/client/audio/worker.ts',
  },
  bundle: true,
  format: 'esm',
  splitting: true,
  outdir: WEB_OUT_DIR,
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
})

await build({
  entryPoints: ['src/client/styles/main.css'],
  bundle: true,
  minify: true,
  outfile: `${WEB_OUT_DIR}/style.css`,
})

await mkdir(LOCAL_CLIENT_DIR, { recursive: true })
const html = await readFile('src/client/index.html', 'utf8')
await writeFile(`${WEB_OUT_DIR}/index.html`, html)
await writeFile(
  `${LOCAL_CLIENT_DIR}/index.html`,
  html.replace('<html lang="en">', '<html lang="en" data-local>'),
)

// Remove stale JS bundles left behind from previous incremental builds.
const activeOutputs = new Set(Object.keys(metafile.outputs))
for (const name of await readdir(WEB_OUT_DIR)) {
  const relativePath = `${WEB_OUT_DIR}/${name}`
  if (name.endsWith('.js') && !activeOutputs.has(relativePath)) {
    await unlink(relativePath)
  }
}

// Collect third-party dependency licenses for all bundled libraries.
const libraries = new Set()
for (const input of Object.keys(metafile.inputs)) {
  const directory =
    input.match(/^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1] ??
    input.match(/^(node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
  if (directory) libraries.add(directory)
}

const notices = []
for (const directory of [...libraries].sort()) {
  const { name, version } = JSON.parse(await readFile(`${directory}/package.json`, 'utf8'))
  const licenseFile = (await readdir(directory)).find((file) =>
    /^license(?:\.md|\.txt)?$/i.test(file),
  )
  if (!licenseFile) throw new Error(`Missing license for ${name}`)
  const licenseText = await readFile(`${directory}/${licenseFile}`, 'utf8')
  notices.push(`${name} ${version}\n${licenseText}`)
}

await writeFile(`${WEB_OUT_DIR}/THIRD_PARTY_NOTICES.txt`, notices.join('\n\n'))
