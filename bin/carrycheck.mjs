#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { open, readdir, readFile, writeFile, stat, realpath } from 'node:fs/promises'
import { join, relative, resolve, sep, isAbsolute, posix } from 'node:path'
import { audit } from '../src/audit.mjs'
import { makeZip } from '../src/zip.mjs'
import { build } from '../scripts/build.mjs'

const usage = [
  'CarryCheck 0.1.0 — offline HTML delivery audit',
  'Usage: carrycheck [directory] [options]',
  '  --entry PATH     Root-relative HTML file (default: index.html)',
  '  --mode file|site Double-click or static site at / (default: file)',
  '  --strict         Exit 1 on warnings as well as errors',
  '  --json           Print a versioned JSON report instead of text',
  '  --report PATH    Create a standalone, interactive HTML report',
  '  --pack PATH      Create ZIP of traced files only when no issues remain',
  '  -h, --help       Show this help',
  'Use a built output directory. Hidden paths, symlinks and node_modules',
  'are skipped. Output files must not exist. Exit codes: 0 pass, 1 findings, 2 failure.'
].join('\n')

async function collect(root) {
  const files = []
  async function walk(base, prefix) {
    const items = await readdir(base, {withFileTypes:true})
    for (const item of items) {
      if (item.isSymbolicLink() || item.name.startsWith('.') || item.name === 'node_modules') continue
      const full = join(base, item.name)
      const path = prefix + item.name
      if (item.isDirectory()) { await walk(full, path + '/'); continue }
      if (!item.isFile()) continue
      if (files.length >= 100000) throw new Error('Point to a build with at most 100,000 files')
      const info = await stat(full)
      async function checkInput() {
        const rel = relative(root, await realpath(full))
        if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('File no longer inside root')
        const now = await stat(full)
        if (now.size !== info.size || now.mtimeMs !== info.mtimeMs) throw new Error('File changed during audit')
      }
      files.push({
        path, size:info.size,
        read:async () => { await checkInput(); return readFile(full) },
        readRange:async (start,end) => {
          await checkInput()
          const handle = await open(full,'r')
          try {
            const data = new Uint8Array(end-start)
            let used = 0
            while (used < data.length) {
              const {bytesRead} = await handle.read(data,used,data.length-used,start+used)
              if (!bytesRead) throw new Error('Unexpected end of file')
              used += bytesRead
            }
            return data
          } finally { await handle.close() }
        }
      })
    }
  }
  await walk(root, '')
  return files
}

// Keep terminal output single-line even for unusual file names.
function plain(s) { return String(s).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, ' ') }
async function main() {
  const {values:v,positionals} = parseArgs({allowPositionals:true, options:{
    entry:{type:'string',default:'index.html'},mode:{type:'string',default:'file'},
    json:{type:'boolean'},strict:{type:'boolean'},pack:{type:'string'},
    report:{type:'string'},help:{type:'boolean',short:'h'}
  }})
  if (v.help) { console.log(usage); return 0 }
  if (positionals.length > 1) throw new Error(usage.split('\n')[1])
  if (v.pack && v.report && resolve(v.pack) === resolve(v.report)) throw new Error('Output paths must be distinct')
  const rawEntry = v.entry.replaceAll('\\','/')
  const entry = posix.normalize(rawEntry)
  if (/^(?:\/|[a-z]:)/i.test(rawEntry) || entry === '..' || entry.startsWith('../')) {
    throw new Error('Entry must be a relative path inside the build directory')
  }
  const files = await collect(await realpath(positionals[0] || '.'))
  const result = await audit(files, {entry, mode:v.mode})
  if (v.json) console.log(JSON.stringify(result,null,2))
  else {
    for (const i of result.issues) console.log(plain([i.level, i.code, i.source + ':' + i.line, i.via, '→', i.target,
      i.hint ? '(found ' + i.hint + ')' : ''].join(' ').trim()))
    const errors = result.issues.filter(i=>i.level === 'error').length
    console.log(plain(result.entry) + ' (' + result.mode + ') · ' + result.files.length + '/' + result.totalFiles +
      ' files · ' + result.bytes + ' bytes · ' + errors + ' errors · ' + (result.issues.length-errors) + ' warnings')
  }
  if (v.report) await writeFile(v.report, await build(result), {flag:'wx'})
  if (v.pack) {
    if (result.issues.length) {
      console.error('ZIP skipped. Resolve all errors and warnings before packing.')
      return 1
    }
    const linked = new Set(result.files.map(f => f.path))
    const archive = await makeZip(files.filter(f => linked.has(f.path)))
    await writeFile(v.pack, archive, {flag:'wx'})
  }
  return !result.ok || (v.strict && result.issues.length) ? 1 : 0
}
try { process.exitCode = await main() }
catch (err) { console.error('CarryCheck: ' + plain(err.message)); process.exitCode = 2 }
