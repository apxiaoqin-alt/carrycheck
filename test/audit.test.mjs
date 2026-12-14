import test from 'node:test'
import assert from 'node:assert/strict'
import { audit } from '../src/audit.mjs'

const from = map => Object.entries(map).map(([path,content]) => {
  const data = typeof content==='string'? new TextEncoder().encode(content) : content
  return {path,size:data.length,read:async()=>data}
})
const run = (html,others={},mode='file') => audit(from({'index.html':html,...others}),{mode})
const codes = r => r.issues.map(i=>i.code)

test('CSS import cycle, escaped Unicode URL, fragment, query and embedded assets',async()=>{
  const r=await run('<link rel=stylesheet href="a/view.css"><img src="data:image/png,abc">',{
    'a/view.css':'@import "b.css"; a{background:url("../%E4%BA%91%20A.png?key=secret#frag")}',
    'a/b.css':'@import "view.css";', '云 A.png':'1', 'notes.txt':'PRIVATE'
  })
  assert.deepEqual(codes(r),[])
  assert.equal(r.embedded,1)
  assert.equal(r.files.length,4)
  assert.equal(r.edges.length,4)
  assert.doesNotMatch(JSON.stringify(r),/secret|PRIVATE|notes\.txt/)
})
test('reports exact spelling and line without silently repairing the reference',async()=>{
  const r=await run('\n\n<img src="logo.png">',{'Logo.png':'data'})
  assert.deepEqual(codes(r),['CASE'])
  assert.equal(r.issues[0].line,3)
  assert.equal(r.issues[0].hint,'Logo.png')
  assert.equal(r.ok,false)
})
test('non-local resources and out-of-root references are never read',async()=>{
  const html='<img src="https://u:password@cdn.invalid/a.jpg?token=secret"><img src="//cdn.example/test"><img src="%2e%2e/pass"><img src="file:///C:/Users/me/x">'
  const r=await run(html)
  assert.deepEqual(codes(r).sort(),['ABSOLUTE','OUTSIDE','REMOTE','REMOTE'])
  assert.doesNotMatch(JSON.stringify(r), /password|token|secret|Users/)
})
test('root-relative paths and local ES modules differ across delivery modes',async()=>{
  const html='<script type=module src="./view.js"></script><img src="/icon.svg">'
  const assets={'view.js':'export default 42','icon.svg':'<svg/>'}
  assert.deepEqual(codes(await run(html,assets)),['ROOT_PATH','FILE_API'])
  assert.deepEqual(codes(await run(html,assets,'site')),[])
})
test('loader and glTF image, relative buffer, embedded texture and missing asset',async()=>{
  const r=await run('<script src="js/start.js"></script>',{
    'js/start.js':'loader.load("mountains/lake.gltf",onLoad)',
    'mountains/lake.gltf':'{"buffers":[{"uri":"geo.bin"}],"images":[{"uri":"data:image/png,123"},\n{"uri":"../textures/cloud.png"}]}',
    'mountains/geo.bin':'abc'
  },'site')
  assert.deepEqual(codes(r),['MISSING'])
  assert.equal(r.embedded,1)
  assert.equal(r.issues[0].target,'textures/cloud.png')
  assert.equal(r.issues[0].line,2)
  assert.equal(r.files.length,4)
})
test('external module imports, document base, relative fetch and import maps',async()=>{
  const html='<base href="app/"><script type="importmap">{"imports":{"lib/":"./vendor/","embedded":"data:application/javascript,ok"}}</script><script type="module" src="js/entry.js"></script>'
  const result=await run(html,{
    'app/js/entry.js':'import "lib/index.js";import "./a.js";fetch("config.json");',
    'app/js/a.js':'import "./entry.js";import "embedded";',
    'app/config.json':'{}','app/vendor/index.js':''
  },'site')
  assert.deepEqual(codes(result),[])
  assert.equal(result.files.length,5)
  assert.equal(result.embedded,1)
})
test('each iframe gets its own document context despite a common external script',async()=>{
  const result=await run('<iframe src="sub/one.html"></iframe><script src="shared.js"></script>',{
    'sub/one.html':'<script src="../shared.js"></script>',
    'shared.js':'fetch("data.txt");','data.txt':'ok'
  },'site')
  assert.deepEqual(codes(result),['MISSING'])
  assert.equal(result.issues[0].target,'sub/data.txt')
})
test('worker execution context and importScripts resolve against worker entry',async()=>{
  const result=await run('<script type="module" src="app/main.js"></script>',{
    'app/main.js':'new Worker(new URL("../work/run.js",import.meta.url));',
    'work/run.js':'importScripts("lib/other.js")',
    'work/lib/other.js':'fetch("data.json")','data.json':'wrong'
  },'site')
  assert.deepEqual(codes(result),['MISSING'])
  assert.equal(result.issues[0].target,'work/data.json')
})
test('directory case conflicts, bad URL encoding and unsupported paths',async()=>{
  const r=await run('<img src="Art/a"><img src="art/b"><img src="bad%ZZ"><img src="a%2fb">',{'Art/a':'','art/b':''})
  assert.deepEqual(codes(r).sort(),['BAD_PATH','BAD_PATH','COLLISION'])
})
test('dynamic resources are warnings, invalid text or invalid glTF blocks packing',async()=>{
  const r=await run('<script>fetch(computed)</script><script src="bad.js"></script><model-viewer src="m.gltf"></model-viewer>',
    {'bad.js':new Uint8Array([255]),'m.gltf':'invalid'},'site')
  assert.deepEqual(codes(r).sort(),['DYNAMIC','ENCODING','INVALID_GLTF'])
  assert.equal(r.issues.at(-1).level,'warning')
})
test('unreachable files and binary resources are never decoded',async()=>{
  const extra=['secret.md','pic.jpg'].map(path=>({path,size:2,read:async()=>{throw Error('unexpected read')}}))
  const r=await audit([...from({'index.html':'<img src="pic.jpg">'}),...extra])
  assert.equal(r.files.length,2)
  assert.equal(r.totalFiles,3)
})
test('invalid roots, duplicate inputs and missing entries fail explicitly',async()=>{
  await assert.rejects(audit(from({'../file':'abc'})))
  await assert.rejects(audit(from({'main.html':''})))
  await assert.rejects(audit([...from({'index.html':''}),...from({'index.html':''})]))
})
