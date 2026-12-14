import { extract } from './extract.mjs'

const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0
const folded = value => value.normalize('NFC').toLowerCase()
const MAX_TEXT = 128 * 1024 * 1024
const truncated = s => s.length > 300 ? s.slice(0, 299) + '…' : s
const folder = path => path.slice(0, path.lastIndexOf('/') + 1)
const noSuffix = url => url.split(/[?#]/, 1)[0]
const network = s => /^(?:https?:|wss?:|ftp:|\/\/)/i.test(s)

function publicUrl(s) {
  // Keep query strings, credentials and embedded payloads out of reports.
  if (/^data:/i.test(s)) return 'data:'
  if (/^file:|^[a-z]:[\\/]/i.test(s)) return 'file:…'
  if (network(s)) {
    try {
      const u = new URL(s, 'https://offline.invalid/')
      return truncated(u.protocol + '//' + u.host + u.pathname)
    } catch { return '[external URL]' }
  }
  return truncated(noSuffix(s))
}

function kindFor(path, via) {
  if (via === 'link[stylesheet]' || via === 'css:import') return 'css'
  if (via === 'script[src]' || via === 'script[module]' || ['js:import','js:worker','js:worker-url','js:importScripts'].includes(via)) return 'js'
  const ext = path.split('.').pop().toLowerCase()
  if (['htm','html','xhtml'].includes(ext)) return 'html'
  if (['js','mjs','cjs'].includes(ext)) return 'js'
  return ['css','svg','gltf','glb'].includes(ext) ? ext : null
}

// Resolve within a virtual root. URL() alone clamps excess ".." to the
// root, which would silently hide references that leave a delivered folder.
function resolveRef(raw, base, mode, isBase = false) {
  const url = raw.trim().replace(/[\t\n\r]/g, '')
  if (!url || url.startsWith('#')) return {skip:true}
  if (/^data:/i.test(url)) return {inline:true}
  if (network(url)) return {code:'REMOTE', target:publicUrl(url)}
  if (/^blob:/i.test(url)) return {code:'BLOB', target:'blob:…'}
  if (/^file:|^[a-z]:[\\/]/i.test(url)) return {code:'ABSOLUTE', target:'file:…'}
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return {code:'SCHEME', target:url.split(':')[0] + ':'}
  if (base.remote) return {code:'REMOTE', target:publicUrl(url)}
  if (base.invalid) return {skip:true}
  const path = noSuffix(url)
  if (!path) return {path:base.path}
  if (path.startsWith('/') && mode === 'file') return {code:'ROOT_PATH',target:publicUrl(url)}
  if (/\\|%2f|%5c/i.test(path)) return {code:'BAD_PATH',target:publicUrl(url)}
  let decoded
  try { decoded = decodeURIComponent(path) } catch { return {code:'BAD_PATH',target:publicUrl(url)} }
  if (/[\x00-\x1f\x7f]/.test(decoded)) return {code:'BAD_PATH',target:publicUrl(url)}
  const parts = path.startsWith('/') ? [] : folder(base.path).split('/').filter(Boolean)
  for (const segment of decoded.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (!parts.length) return {code:'OUTSIDE',target:publicUrl(url)}
      parts.pop()
    } else parts.push(segment)
  }
  const isDir = /(?:^|\/)\.{1,2}$|\/$/.test(decoded)
  if (isDir && !isBase && mode === 'file') return {code:'DIRECTORY',target:publicUrl(url)}
  if (isDir && !isBase) parts.push('index.html')
  return {path:parts.join('/') + (isDir && isBase && parts.length ? '/' : '')}
}

function remap(url, imports) {
  if (!imports) return null
  if (Object.hasOwn(imports, url) && typeof imports[url] === 'string') return imports[url]
  let match = ''
  for (const key of Object.keys(imports)) {
    if (key.length > match.length && key.endsWith('/') && url.startsWith(key) &&
        typeof imports[key] === 'string' && imports[key].endsWith('/')) match = key
  }
  return match ? imports[match] + url.slice(match.length) : null
}

// glTF 2.0 section 4.4: extract just the first JSON chunk. Avoid copying
// geometry and image buffers when the input provides byte-range reads.
async function glbJson(file, budget) {
  if (file.size < 20 || file.size % 4 !== 0) return {code:'INVALID_GLB'}
  let range = file.readRange?.bind(file)
  if (!range) {
    if (file.size > MAX_TEXT) return {code:'TEXT_LIMIT'}
    const buffer = await file.read()
    if (buffer.length !== file.size) throw new Error('File changed during audit')
    range = (start, end) => buffer.subarray(start,end)
  }
  const bytes = await range(0,20)
  if (bytes.byteLength !== 20) return {code:'INVALID_GLB'}
  const header = new DataView(bytes.buffer,bytes.byteOffset,20)
  const word = pos => header.getUint32(pos,true)
  const size = word(12)
  if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== file.size ||
      word(16) !== 0x4e4f534a || size % 4 !== 0 || !size || 20+size > file.size) {
    return {code:'INVALID_GLB'}
  }
  if (size > budget) return {code:'TEXT_LIMIT'}
  const raw = await range(20,20+size)
  if (raw.length !== size) return {code:'INVALID_GLB'}
  return {raw}
}

function portabilityIssue(path) {
  return path.split('/').some(p => /[<>:"|?*\x00-\x1f]|[. ]$/.test(p) ||
    /^(?:aux|nul|prn|con|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))
}

/**
 * Read only resources reachable from a single entry. Input objects:
 * {path: POSIX relative path, size: number, read: async () => Uint8Array}.
 * No filesystem or network access except the caller's supplied readers.
 */
export async function audit(files, { entry = 'index.html', mode = 'file' } = {}) {
  if (!['file','site'].includes(mode)) throw new Error('Mode must be file or site')
  const index = new Map(), variants = new Map()
  for (const f of files) {
    if (typeof f.path !== 'string' || f.path.includes('\\') || f.path.split('/').some(x => !x || x === '.' || x === '..') ||
        !Number.isSafeInteger(f.size) || f.size < 0 || typeof f.read !== 'function') throw new Error('Invalid input file')
    if (index.has(f.path)) throw new Error('Duplicate input path')
    index.set(f.path, f)
    const key = folded(f.path)
    if (!variants.has(key)) variants.set(key, [])
    variants.get(key).push(f.path)
  }
  if (!index.has(entry) || kindFor(entry) !== 'html') throw new Error('Select an existing HTML entry under the project root')
  const used = new Set(), parsed = new Map(), visited = new Set(), linked = new Set()
  const issues = [], edges = [], seenIssues = new Set(), queue = []
  const names = new Map()
  let embedded = 0, referenceCount = 0, bytes = 0, decodedBytes = 0

  function report(code, ref, level = 'error', hint) {
    const issue = {level, code, ...ref, ...(hint ? {hint} : {})}
    const key = JSON.stringify(issue)
    if (!seenIssues.has(key)) { seenIssues.add(key); issues.push(issue) }
  }
  function visit(path, via, doc) {
    if (!used.has(path)) {
      used.add(path)
      bytes += index.get(path).size
      const at = {source:path, line:1, via:'path', target:path}
      if (portabilityIssue(path)) report('NONPORTABLE', at)
      // Include parent directories: Fonts/a and fonts/b collide on disk.
      let prefix = ''
      for (const component of path.split('/')) {
        prefix += component
        const key = folded(prefix)
        if (names.has(key) && names.get(key) !== prefix) report('COLLISION', at)
        names.set(key,prefix)
        prefix += '/'
      }
      if (variants.get(folded(path)).length > 1) report('COLLISION', at)
    }
    const kind = kindFor(path, via)
    if (!kind) return
    // Each document can have a different base URL and import map.
    const context = kind === 'js' ? doc?.id : ''
    const key = JSON.stringify([path,kind,context])
    if (visited.has(key)) return
    visited.add(key)
    if (queue.length >= 20000) throw new Error('More than 20,000 document/resource contexts')
    queue.push({path,kind,doc})
  }
  visit(entry, 'entry')
  for (let n = 0; n < queue.length; n++) {
    const {path,kind,doc:parent} = queue[n]
    const f = index.get(path)
    const cacheKey = JSON.stringify([path,kind])
    if (!parsed.has(cacheKey)) {
      let raw
      const budget = Math.min(MAX_TEXT, 256 * 1024 * 1024 - decodedBytes)
      const location = {source:path,line:1,via:kind,target:path}
      if (kind === 'glb') {
        const chunk = await glbJson(f,budget)
        if (chunk.code) { report(chunk.code,location); continue }
        raw = chunk.raw
      } else {
        if (f.size > budget) { report('TEXT_LIMIT',location); continue }
        raw = await f.read()
        if (raw.length !== f.size) throw new Error('Input changed during the scan')
      }
      let content
      try { content = new TextDecoder('utf-8',{fatal:true}).decode(raw) }
      catch { report('ENCODING', {source:path,line:1,via:kind,target:path}); continue }
      decodedBytes += raw.length
      parsed.set(cacheKey, extract(content,kind === 'glb' ? 'gltf' : kind))
    }
    const result = parsed.get(cacheKey)
    let base = {path}
    if (result.base) {
      const b = resolveRef(result.base, base, mode, true)
      if (b.code || b.inline) {
        report(b.code || 'BAD_PATH', {source:path,line:result.baseLine || 1,via:'base[href]',target:publicUrl(result.base)})
        base = b.code === 'REMOTE' ? {remote:true} : {invalid:true}
      } else if (b.path !== undefined) base = b
    }
    const doc = kind === 'html' || !parent ? {id:path,base,imports:result.importMap} : parent
    for (const note of result.notes || []) {
      report(note.code, {source:path,line:note.line,via:kind,target:truncated(note.detail || '')},
        note.code === 'INVALID_GLTF' ? 'error' : 'warning')
    }
    for (const {url, line, via} of result.refs) {
      if (++referenceCount > 250000) throw new Error('More than 250,000 references')
      const at = {source:path,line,via}
      let from = ['js:fetch','js:worker','js:load','js:src','js:importScripts'].includes(via) ? doc.base : base
      let value = url
      if (via === 'js:import') {
        const mapped = remap(url,doc.imports)
        if (mapped !== null) { value = mapped; from = doc.base }
        else if (!/^(?:\.{1,2}\/|\/|[A-Za-z][A-Za-z0-9+.-]*:)/.test(url)) {
          report('BARE_IMPORT',{...at,target:publicUrl(url)})
          continue
        }
      }
      const resolved = resolveRef(value, from, mode)
      if (resolved.skip) continue
      if (resolved.inline) { embedded++; continue }
      if (resolved.code) {
        report(resolved.code, {...at,target:resolved.target}, resolved.code === 'BLOB' ? 'warning' : 'error')
        continue
      }
      const target = resolved.path
      const ref = {...at,target}
      if (!index.has(target)) {
        const alternatives = variants.get(folded(target))
        if (alternatives?.length === 1) report('CASE', ref, 'error', alternatives[0])
        else report(alternatives ? 'COLLISION' : 'MISSING',ref)
        continue
      }
      const edge = JSON.stringify(ref)
      if (!linked.has(edge)) { linked.add(edge); edges.push(ref) }
      if (mode === 'file' && (['js:fetch','js:fetch-url','js:load','js:worker','js:worker-url','js:import','js:importScripts','script[module]','link[modulepreload]'].includes(via) || via.startsWith('model-viewer['))) {
        report('FILE_API', ref,'warning')
      }
      const nextDoc = (via === 'js:worker' || via === 'js:worker-url')
        ? {id:'worker:' + target,base:{path:target}} : doc
      visit(target,via,nextDoc)
    }
  }
  const list = [...used].sort(compare).map(path => ({path,size:index.get(path).size}))
  issues.sort((a,b) => compare(a.level,b.level) || compare(a.source,b.source) || a.line-b.line || compare(a.code,b.code))
  return {version:1, entry, mode, totalFiles:index.size, files:list, bytes, referenceCount,
    embedded, edges, issues, ok:!issues.some(i => i.level === 'error')}
}
