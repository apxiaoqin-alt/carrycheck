import test from 'node:test';
import assert from 'node:assert/strict';
import { extract } from '../src/extract.mjs';

const list = (s, kind = 'html') => extract(s, kind).refs.map(r => [r.url, r.line, r.via]);

test('HTML respects attribute boundaries, entities, first base and ignored content', () => {
  const html = [
    '<!-- <img src=comment> --> <base target="_blank"><BASE href="../docs/">',
    '<base href="ignored/"><a href="other.html">next</a><link rel=canonical href="https://host">',
    '<LINK href=theme.css REL="alternate StyleSheet"><title><img src=title></title>',
    '<IMG alt="> <img src=no>"',
    ' src="c&#x61;t&#46;png?a=1&amp;b=2" SRC="second.png">',
    '<textarea><img src=text></textarea><script type=application/json>"fetch(123)"</script>',
    '<script type=module src="app.mjs">fetch("ignored")</script><script src=classic.js></script>',
  ].join('\r\n');
  assert.equal(extract(html, 'html').base, '../docs/');
  assert.equal(extract('\n\n' + html, 'html').baseLine, 3);
  assert.deepEqual(list(html), [
    ['theme.css', 3, 'link[stylesheet]'], ['cat.png?a=1&b=2', 5, 'img[src]'],
    ['app.mjs', 7, 'script[module]'], ['classic.js', 7, 'script[src]'],
  ]);
});

test('responsive sources retain data commas and multilines', () => {
  assert.deepEqual(list('<picture><source srcset="data:image/png;base64,AAAA 1x,\n big.jpg 2x">\n' +
    '<img srcset="first.png, second.png 2x" src=fall.png></picture>'), [
    ['data:image/png;base64,AAAA', 1, 'source[srcset]'], ['big.jpg', 2, 'source[srcset]'],
    ['first.png', 3, 'img[srcset]'], ['second.png', 3, 'img[srcset]'], ['fall.png', 3, 'img[src]'],
  ]);
});

test('media, frames and SVG resource links omit navigation', () => {
  assert.deepEqual(list('<video poster=p.jpg src=v.mp4><track src=v.vtt></video>\r' +
    '<object data=f.pdf></object><iframe src="frame.html"></iframe>'), [
    ['p.jpg', 1, 'video[poster]'], ['v.mp4', 1, 'video[src]'], ['v.vtt', 1, 'track[src]'],
    ['f.pdf', 2, 'object[data]'], ['frame.html', 2, 'iframe[src]'],
  ]);
  assert.deepEqual(list('<svg><use href="symbols.svg#logo" /><a href="x"><image xlink:href="p.jpg"/></a>' +
    '<rect fill="url(colors.svg#g)"/></svg>', 'svg'), [
    ['symbols.svg#logo', 1, 'use[href]'], ['p.jpg', 1, 'image[xlink:href]'],
    ['colors.svg#g', 1, 'css:url'],
  ]);
});

test('CSS differentiates imports, opaque content, comments and escaped paths', () => {
  assert.deepEqual(list('/* url(ignored) */ @import "a.css" screen;\n' +
    '@IMPORT /* theme */ URL("b.css");\na{content:"url(ignore)";background:url(a\\ b.png)}\n' +
    '@font-face{src:local(Test),url("f\\6f nt.woff2") format("woff2")}', 'css'), [
    ['a.css', 1, 'css:import'], ['b.css', 2, 'css:import'],
    ['a b.png', 3, 'css:url'], ['font.woff2', 4, 'css:url'],
  ]);
});

test('sub-language source lines refer to the containing file', () => {
  assert.deepEqual(list('<style>\n.x{background:url(p.jpg)}\n</style>\n' +
    '<p style="background:url(&quot;a.png&quot;)"></p>\n' +
    '<script type="module">\n import x from "./x.js"\n fetch("./pets.json")\n</script>'), [
    ['p.jpg', 2, 'css:url'], ['a.png', 4, 'css:url'],
    ['./x.js', 6, 'js:import'], ['./pets.json', 7, 'js:fetch'],
  ]);
});

test('literal JS calls and imports ignore strings, regexps and comments', () => {
  const js = [
    'const re = /fetch("regexp")/; /* import("comment") */ // fetch(dynamic)',
    'const s = "fetch(1)"; const other = `import("not-real")`;',
    'import "./setup.mjs"; export {a} from "./module.mjs";',
    'import(/* chunk */ "./chunk.js"); fetch(`b\\x69n/file`, {});',
    'const asset = new URL("../example.glb", import.meta.url);',
    'new Worker("worker.js"); new SharedWorker(new URL("./extra.js", import.meta.url));',
    'new T.GLTFLoader().load("model.gltf?v=2", run); loader.loadAsync("scene.glb");',
  ].join('\n');
  assert.deepEqual(list(js, 'js'), [
    ['./setup.mjs', 3, 'js:import'], ['./module.mjs', 3, 'js:import'],
    ['./chunk.js', 4, 'js:import'], ['bin/file', 4, 'js:fetch'],
    ['../example.glb', 5, 'js:url'], ['worker.js', 6, 'js:worker'],
    ['./extra.js', 6, 'js:worker-url'], ['model.gltf?v=2', 7, 'js:load'], ['scene.glb', 7, 'js:load'],
  ]);
  assert.deepEqual(extract(js, 'js').notes, []);
});

test('dynamic calls produce bounded diagnostics and no invented paths', () => {
  const js = 'fetch("./" + name); fetch(`files/${name}`);\nimport(chunk); new Worker(worker);';
  const { refs, notes } = extract(js, 'js');
  assert.deepEqual(refs, []);
  assert.ok(notes.every(n => n.code === 'DYNAMIC'));
  assert.deepEqual(notes.map(n => [n.detail, n.line]), [
    ['js:fetch', 1], ['js:import', 2], ['js:worker', 2],
  ]);
});

test('resource loaders and nested URL constructors distinguish literal and runtime requests', () => {
  const { refs, notes } = extract([
    'new T.TextureLoader().load(p.url, assign); loader.load(next);',
    'document.load(other); fetch(new URL("https://example.com/a.bin"));',
    'fetch(new URL("data.json", import.meta.url));',
    'fetch(new URL(name, import.meta.url));',
  ].join('\n'), 'js');
  assert.deepEqual(refs, [
    { url: 'https://example.com/a.bin', line: 2, via: 'js:fetch' },
    { url: 'data.json', line: 3, via: 'js:fetch-url' },
  ]);
  assert.deepEqual(notes.map(n => [n.detail, n.line]), [['js:load', 1], ['js:fetch-url', 4]]);
});

test('computed src assignments warn once per source without treating comparisons as loads', () => {
  for (const rhs of ['path', '"img/" + name', '`img/${name}.png`', 'chooseUrl(item)']) {
    const result = extract('const img = new Image();\nimg.src = ' + rhs + ';\nimg.src = next;', 'js');
    assert.deepEqual(result.refs, []);
    assert.deepEqual(result.notes, [{code:'DYNAMIC', line:2, detail:'js:src'}]);
  }
  const js = 'if (img.src === other.src || img.src == text) img.src = "real.png";' +
    ' icon.src = new URL("./icon.svg", import.meta.url).href;';
  const {refs, notes} = extract(js, 'js');
  assert.deepEqual(notes, []);
  assert.deepEqual(refs.map(r=>r.url), ['real.png','./icon.svg']);
});

test('model-viewer URLs include previews and lighting but skip named environments', () => {
  const markup = '<model-viewer src="m.glb" poster="cover.jpg" environment-image="env.hdr"\n' +
    'skybox-image="sky.jpg" ios-src="phone.usdz"></model-viewer>\n' +
    '<model-viewer environment-image="legacy"></model-viewer><model-viewer environment-image=neutral>';
  assert.deepEqual(list(markup), [
    ['m.glb', 1, 'model-viewer[src]'], ['cover.jpg', 1, 'model-viewer[poster]'],
    ['env.hdr', 1, 'model-viewer[environment-image]'], ['sky.jpg', 2, 'model-viewer[skybox-image]'],
    ['phone.usdz', 2, 'model-viewer[ios-src]'],
  ]);
});

test('worker imports, direct src assignments and URL-based workers retain their resolution contexts', () => {
  const js = [
    'self.importScripts("theme.js", "./data.mjs", "../lib.js");',
    'img.src = "preview.png"; audio.src = "partial/" + name;',
    'new Worker(new URL("worker.js", import.meta.url), {type:"module"});',
    'script.src = "inject.js"',
    'script.defer = true;',
  ].join('\n');
  assert.deepEqual(list(js, 'js'), [
    ['theme.js', 1, 'js:importScripts'], ['./data.mjs', 1, 'js:importScripts'],
    ['../lib.js', 1, 'js:importScripts'], ['preview.png', 2, 'js:src'],
    ['worker.js', 3, 'js:worker-url'], ['inject.js', 4, 'js:src'],
  ]);
});

test('leave import-map resolution to the document context, once per specifier', () => {
  const html = '<script type="importmap">{"imports":{"three":"./three.js","./three.js":"./other.js"}}</script>' +
    '<script type="module">import * as T from "three";</script>';
  const result = extract(html, 'html');
  assert.equal(result.importMap.three, './three.js');
  assert.equal(result.refs[0].url, 'three');
});

test('glTF external images and buffers retain the order of the source', () => {
  const scene = '{\n"images":[{"bufferView":3},{"uri":"色彩.png"}],\n"buffers":[{"uri":"scene.bin"}]}';
  assert.deepEqual(list(scene, 'gltf'), [
    ['色彩.png', 2, 'gltf:image'], ['scene.bin', 3, 'gltf:buffer'],
  ]);
  for (const invalid of ['not json', '{"buffers":{}}', '{"images":[{"uri":123}]}']) {
    assert.equal(extract(invalid, 'gltf').notes[0].code, 'INVALID_GLTF');
  }
});

test('embedded data and import maps remain compact without losing later references', () => {
  const payload = 'data:text/javascript;base64,' + 'A'.repeat(2 ** 20);
  const html = '<script type="importmap">{"imports":{"three":"' + payload + '","pkg/":"./lib/"}}</script>' +
    '<script type="application/json">"' + payload + '"</script>\n<img src="' + payload + '">' +
    '<script type="module" src="entry.js"></script>';
  const result = extract(html, 'html');
  assert.deepEqual(result.importMap, { three: 'data:', 'pkg/': './lib/' });
  assert.deepEqual(result.refs.map(r => r.url), ['data:', 'entry.js']);
  assert.ok(JSON.stringify(result).length < 300);
});
