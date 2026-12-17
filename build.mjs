import { build } from 'esbuild'
import { copyFile, readFile, writeFile, readdir, unlink } from 'node:fs/promises'
const { metafile } = await build({
  metafile: true,
  entryPoints: ['src/client/app.ts', 'src/client/music.ts'],
  bundle: true,
  format: 'esm',
  splitting: true,
  outdir: 'dist/web',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
})
await copyFile('src/client/style.css', 'dist/web/style.css')
const html = await readFile('src/client/index.html', 'utf8')
await writeFile('dist/web/index.html', html)
await writeFile(
  'dist/client/index.html',
  html.replace('<html lang="en">', '<html lang="en" data-local>'),
)

// Keep generated bundles and notices in sync after an incremental build.
for (const name of await readdir('dist/web')) {
  const path = 'dist/web/' + name
  if (/^(chunk|fit-parser)-[A-Z0-9]+\.js$/.test(name) && !metafile.outputs[path]) await unlink(path)
}
const libraries = new Set()
for (const input of Object.keys(metafile.inputs)) {
  const directory =
    input.match(/^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1] ??
    input.match(/^(node_modules\/[^/]+)\//)?.[1]
  if (directory) libraries.add(directory)
}
const notices = []
for (const directory of [...libraries].sort()) {
  const { name, version } = JSON.parse(await readFile(directory + '/package.json', 'utf8'))
  const license = (await readdir(directory)).find((file) => /^license(?:\.md|\.txt)?$/i.test(file))
  if (!license) throw Error('Missing license for ' + name)
  notices.push(name + ' ' + version + '\n' + (await readFile(directory + '/' + license, 'utf8')))
}
await writeFile('dist/web/THIRD_PARTY_NOTICES.txt', notices.join('\n\n'))
