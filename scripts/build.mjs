import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const read = async path => (await readFile(new URL('../' + path, import.meta.url), 'utf8')).replaceAll('\r\n','\n')
export async function fixture() {
  // Explicit allowlist: unrelated local files must never be embedded in reports.
  const names = ['index.html','assets/campus.svg','assets/mark.svg','scripts/walk.js','styles/view.css','notes.txt']
  const files = {}
  for (const path of names) files[path] = await read('examples/campus/' + path)
  return files
}
// Each core module has a single export. Keep user data in a non-executable
// JSON island. Escape '<' even when it occurs inside a report filename.
async function moduleBody(name, symbol) {
  const source = await read('src/' + name + '.mjs')
  return 'const ' + symbol + ' = (() => {\n' +
    source.replace(/^import .*$/gm,'').replace(/^export /gm,'') +
    '\nreturn ' + symbol + ';\n})();\n'
}
export async function build(report = null) {
  const source = (await moduleBody('extract','extract')) + (await moduleBody('audit','audit')) +
    (await moduleBody('zip','makeZip')) + await read('web/app.js')
  const data = JSON.stringify({report,example:await fixture()}).replaceAll('<','\\u003c')
  const css = await read('web/style.css')
  const license = await read('LICENSE')
  return (await read('web/index.html')).replace('/* STYLE */', () => css)
    .replace('<!doctype html>', () => '<!doctype html>\n<!--\n'+license+'-->')
    .replace('/* DATA */', () => data)
    .replace('/* SCRIPT */', () => source.replace(/<\/script/gi,'<\\/script'))
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await mkdir('dist', {recursive:true})
  await writeFile('dist/CarryCheck.html', await build())
  console.log('Built dist/CarryCheck.html')
}
