import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { build } from '../scripts/build.mjs'

const exe=fileURLToPath(new URL('../bin/carrycheck.mjs',import.meta.url))
const sample=fileURLToPath(new URL('../examples/campus/',import.meta.url))
const cli=(...args)=>spawnSync(process.execPath,[exe,...args],{encoding:'utf8'})
async function tmp(t) {
  const root=await mkdtemp(join(tmpdir(),'carrycheck-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  return root
}
test('valid sample, reproducible archive, standalone report and overwrite prevention',async t=>{
  const root=await tmp(t)
  const zip=join(root,'out.zip'), zip2=join(root,'same.zip'), report=join(root,'report.html')
  const first=cli(sample,'--json','--pack',zip,'--report',report)
  assert.equal(first.status,0,first.stderr)
  assert.equal(JSON.parse(first.stdout).files.length,5)
  assert.match(await readFile(report,'utf8'),/id="payload"/)
  assert.equal(cli(sample,'--pack',zip2).status,0)
  assert.deepEqual(await readFile(zip),await readFile(zip2))
  assert.equal(cli(sample,'--pack',zip).status,2)
})
test('strict mode and pack refuse computed paths, regular audit permits review',async t=>{
  const root=await tmp(t)
  await writeFile(join(root,'index.html'),'<script>fetch(target)</script>')
  assert.equal(cli(root).status,0)
  assert.equal(cli(root,'--strict').status,1)
  const dest=join(root,'result.zip')
  assert.equal(cli(root,'--pack',dest).status,1)
  await assert.rejects(access(dest))
})
test('invalid arguments and missing files have distinct exit statuses',async t=>{
  const root=await tmp(t)
  assert.equal(cli(root).status,2)
  assert.equal(cli('--help').status,0)
  assert.equal(cli(sample,'--bad').status,2)
  await writeFile(join(root,'index.html'),'<img src="logo.png">')
  const error=cli(root,'--json')
  assert.equal(error.status,1)
  assert.equal(JSON.parse(error.stdout).issues[0].code,'MISSING')
})
test('report payload serialization remains inert and reversible', async()=>{
  const message='</script><img src=x> & $&'
  const html=await build({message})
  const raw=html.split('<script id="payload" type="application/json">')[1].split('</script>')[0]
  assert.doesNotMatch(raw,/</)
  assert.equal(JSON.parse(raw).report.message,message)
  assert.equal(await build(), await build())
})
test('entry paths accept dot-relative forms and reject paths outside the build',()=>{
  for (const entry of ['./index.html','.\\index.html','styles/../index.html']) {
    const run=cli(sample,'--entry',entry,'--strict','--json')
    assert.equal(run.status,0,run.stderr)
    assert.equal(JSON.parse(run.stdout).entry,'index.html')
  }
  for (const entry of ['../index.html','/index.html','C:\\index.html']) {
    assert.equal(cli(sample,'--entry',entry).status,2)
  }
})
test('computed image assignments stop strict audits and incomplete archives',async t=>{
  const root=await tmp(t)
  const dest=join(root,'incomplete.zip')
  await writeFile(join(root,'index.html'),'<script>image.src = "./img/" + theme + ".png"</script>')
  const run=cli(root,'--json','--pack',dest)
  assert.equal(run.status,1)
  const [issue]=JSON.parse(run.stdout).issues
  assert.equal(issue.code,'DYNAMIC')
  assert.equal(issue.target,'js:src')
  assert.equal(cli(root,'--strict').status,1)
  await assert.rejects(access(dest))
})
