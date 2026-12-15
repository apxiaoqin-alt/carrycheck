import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { build } from '../scripts/build.mjs'
import { releaseAssets } from '../scripts/package-release.mjs'

const read = path => readFile(new URL('../'+path,import.meta.url),'utf8')
const repo = 'https://github.com/apxiaoqin-alt/carrycheck'
const names = ['CarryCheck.html','CarryCheck-offline.zip','SHA256SUMS.txt']

test('public downloads are reproducible and match the standalone build and checksum file',async()=>{
  const first=await releaseAssets(), second=await releaseAssets()
  assert.deepEqual([...first.keys()],names)
  assert.deepEqual(first,second)
  assert.equal(first.get('CarryCheck.html').toString(),await build())
  const expected=names.slice(0,2).map(name=>{
    const hash=createHash('sha256').update(first.get(name)).digest('hex')
    return hash+'  '+name+'\n'
  }).join('')
  assert.equal(first.get('SHA256SUMS.txt').toString(),expected)
  const version=JSON.parse(await read('package.json')).version
  assert.ok((await read('bin/carrycheck.mjs')).includes('CarryCheck '+version+' '))
  assert.ok((await read('tools/review.py')).includes('VERSION = "'+version+'"'))
  const kit = first.get('CarryCheck-offline.zip')
  for(const path of ['tools/README.md','tools/smoke.py','tools/review.py','tools/runner.py',
    'tools/review-report.html','examples/campus-review.json']) {
    assert.ok(Buffer.from(kit).includes(Buffer.from(path)),path)
  }
})

test('both READMEs point to public assets and every issue route exists',async()=>{
  for(const path of ['README.md','README.zh-CN.md']) {
    const doc=await read(path)
    for(const name of [...names,'CarryCheck-review.html']) assert.ok(doc.includes(repo+'/releases/latest/download/'+name),path+' '+name)
    assert.doesNotMatch(doc,/sign in to github and open|登录 GitHub，打开/i)
    for(const template of ['incorrect-result.yml','bug.yml','feature.yml']) {
      assert.ok(doc.includes(repo+'/issues/new?template='+template),path+' '+template)
      assert.match(await read('.github/ISSUE_TEMPLATE/'+template),/^body:/m)
    }
  }
})
