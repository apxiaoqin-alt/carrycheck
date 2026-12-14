import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

test('annotation wrapper: strict mode, path bounds and escaped annotation lines',async t=>{
  const root=await mkdtemp(join(tmpdir(),'cc-action-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const script=fileURLToPath(new URL('../scripts/action.mjs',import.meta.url))
  const run=(strict='true',dir='.')=>spawnSync(process.execPath,[script],{encoding:'utf-8',env:{
    ...process.env,GITHUB_WORKSPACE:root,CC_DIRECTORY:dir,CC_STRICT:strict,CC_MODE:'file',CC_ENTRY:'a,b.html'
  }})
  const entry=join(root,'a,b.html')
  await writeFile(entry,'<img src="nothing.png">')
  const failed=run()
  assert.equal(failed.status,1)
  assert.match(failed.stdout,/::error file=a%2Cb.html,line=1,title=CarryCheck MISSING::/)
  await writeFile(entry,'<script>fetch(name)</script>')
  assert.equal(run().status,1)
  assert.equal(run('false').status,0)
  assert.equal(run('true','..').status,2)
  await writeFile(entry,'<p>Ready</p>')
  assert.equal(run().status,0)
})
