import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

function annotation(value) {
  return String(value).replaceAll('%','%25').replaceAll('\r','%0D')
    .replaceAll('\n','%0A').replaceAll(':','%3A').replaceAll(',','%2C')
}
try {
  const {GITHUB_WORKSPACE,CC_DIRECTORY,CC_ENTRY,CC_MODE,CC_STRICT} = process.env
  if (!CC_DIRECTORY || !['true','false'].includes(CC_STRICT)) throw new Error()
  const workspace = realpathSync(GITHUB_WORKSPACE)
  const full = realpathSync(resolve(workspace,CC_DIRECTORY))
  const folder = relative(workspace,full)
  if (isAbsolute(folder) || folder === '..' || folder.startsWith('..'+sep)) throw new Error()
  const cli = fileURLToPath(new URL('../bin/carrycheck.mjs',import.meta.url))
  let raw
  try {
    raw = execFileSync(process.execPath,[cli,full,'--entry',CC_ENTRY,'--mode',CC_MODE,'--json'],
      {stdio:['ignore','pipe','pipe'],maxBuffer:64*1024*1024})
  } catch (error) {
    if (error.status !== 1) throw error
    raw = error.stdout
  }
  const result = JSON.parse(raw)
  for (const i of result.issues.slice(0,50)) {
    const path = (folder ? folder.split(sep).join('/')+'/' : '') + i.source
    const title = 'CarryCheck '+i.code
    console.log('::'+i.level+' file='+annotation(path)+',line='+i.line+',title='+title+'::'+
      annotation(i.via+' → '+i.target+(i.hint?' (found '+i.hint+')':'')))
  }
  console.log('CarryCheck traced '+result.files.length+' files. Findings: '+result.issues.length+
    (result.issues.length>50?' (showing first 50)':''))
  if (!result.ok || (CC_STRICT==='true' && result.issues.length)) process.exitCode=1
} catch {
  console.error('::error::CarryCheck failed. Verify the build directory, entry, delivery mode and Node version.')
  process.exitCode=2
}
