import test from 'node:test'
import assert from 'node:assert/strict'
import { audit } from '../src/audit.mjs'
import { spawnSync } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

function model(size) {
  const json = JSON.stringify({asset:{version:'2.0'},images:[{uri:'wall.png'}]})
  const length = Math.ceil(Buffer.byteLength(json)/4)*4
  const data = Buffer.alloc(20 + length,0x20)
  data.write('glTF')
  data.writeUInt32LE(2,4)
  data.writeUInt32LE(size || data.length,8)
  data.writeUInt32LE(length,12)
  data.write('JSON',16)
  data.write(json,20)
  return data
}
const html = Buffer.from('<model-viewer src="lake.glb"></model-viewer>')
const entry = {path:'index.html',size:html.length,read:async()=>html}

test('GLB external image is traced from disk through the CLI',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cc-glb-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await writeFile(join(dir,'index.html'),html)
  await writeFile(join(dir,'lake.glb'),model())
  const cli=fileURLToPath(new URL('../bin/carrycheck.mjs',import.meta.url))
  const result=spawnSync(process.execPath,[cli,dir,'--mode','site','--json'])
  assert.equal(result.status,1)
  const issue=JSON.parse(result.stdout).issues[0]
  assert.equal(issue.target,'wall.png')
  assert.equal(issue.via,'gltf:image')
})
test('large GLB reader requests header and JSON bytes only',async()=>{
  const size=768*1024*1024, header=model(size), reads=[]
  const result=await audit([entry,{path:'lake.glb',size,read:async()=>assert.fail('whole model read'),
    readRange:async(a,b)=>{reads.push([a,b]);return header.subarray(a,b)}},
    {path:'wall.png',size:1,read:async()=>new Uint8Array([0])}],{mode:'site'})
  assert.equal(result.issues.length,0)
  assert.equal(result.files.length,3)
  assert.deepEqual(reads,[[0,20],[20,header.length]])
})
test('invalid GLB headers and truncated chunks are blocking findings',async()=>{
  const badLength=model()
  badLength.writeUInt32LE(0x100000,12)
  for(const bytes of [Buffer.alloc(3),Buffer.alloc(32),badLength,model(32)]) {
    const result=await audit([entry,{path:'lake.glb',size:bytes.length,read:async()=>bytes}],{mode:'site'})
    assert.equal(result.issues[0].code,'INVALID_GLB')
  }
})
