import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {makeZip} from '../src/zip.mjs';

function file(path, text = '') {
  const data = Buffer.from(text);
  return {path, read: async () => data};
}

test('ZIP is byte-identical across input orders and optional size hints', async () => {
  const a = file('z 🧊.txt', '你好');
  const b = file('A/index.html', '123456789');
  const bytes = await makeZip([a, b]);
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(bytes, await makeZip([{...b, size: 9}, {...a, size: 6}]));
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(14, true), 0xcbf43926); // standard CRC32 check value
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(bytes.length - 12, true), 2);
});

test('empty archive has just the directory footer', async () => {
  const bytes = await makeZip([]);
  assert.deepEqual([...bytes], [0x50, 0x4b, 5, 6, ...Array(18).fill(0)]);
});

test('rejects non-portable paths before reading any data', async () => {
  let reads = 0;
  const first = {path: 'index.html', read: async () => { reads++; return new Uint8Array(); }};
  for (const path of [
    '', '.', '..', './a', '../a', 'a/../x', 'a/.', '/a', 'a//b', 'a/', 'C:/a',
    'a\\b', 'a\0b', 'a\nb', 'a\ud800b', 'a?b', 'a*', 'a:b', 'a<', 'a>', 'a"', 'a|b',
    'a.exe ', 'x./a', 'x/.. /b', 'CON.txt', 'aux', 'nUl.jpg', 'cOn .log', 'COM3/a',
    'LPT¹', 'conout$.html', 'x/PRN.bmp', 'a'.repeat(256), '汉'.repeat(86),
    'a/'.repeat(32768) + 'x'
  ]) {
    await assert.rejects(makeZip([first, file(path)]), /ZIP path/, JSON.stringify(path));
  }
  assert.equal(reads, 0);
});

test('detects duplicate names, file/directory conflicts, NFC and case aliases', async () => {
  for (const [a,b] of [
    ['a', 'a'], ['a', 'a/b'], ['a/b', 'a'], ['img/x', 'IMG/y'],
    ['img/a.svg', 'img/A.svg'], ['café', 'cafe\u0301']
  ]) {
    await assert.rejects(makeZip([file(a), file(b)]), /Conflicting ZIP paths/);
  }
  await makeZip([file('a/a'), file('a/b'), file('auxiliary.txt'), file('com10.txt')]);
});

test('enforces count, byte budget, and declared sizes', async () => {
  await assert.rejects(makeZip(Array(65535).fill(file('a'))), /65,534/);
  const huge = {...file('large.bin'), size: 256 * 1024 * 1024};
  await assert.rejects(makeZip([huge]), /256 MiB/);
  await assert.rejects(makeZip([{...huge, size: -1}]), /Invalid byte size/);
  await assert.rejects(makeZip([{...huge, size: 5}]), /size changed/);
  await assert.rejects(makeZip([{path: 'a', read: async () => 'a'}]), /Expected bytes/);
});

test('readers can reuse one buffer without corrupting earlier files', async () => {
  const buffer = Buffer.alloc(1);
  const entries = ['a', 'b'].map(path => ({path, read: async () => buffer.fill(path)}));
  assert.deepEqual(await makeZip(entries), await makeZip([file('a', 'a'), file('b', 'b')]));
});

test('Python zipfile validates every CRC, filename, timestamp and byte', async t => {
  const python = (process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'])
    .find(exe => spawnSync(exe, ['-c', 'import sys; sys.exit(sys.version_info.major != 3)']).status === 0);
  if (!python) return t.skip('Python 3 is optional');

  const bytes = await makeZip([
    file('展览/入口.html', 'abc'), file('empty'), file('a 1.txt', '🧊'),
    {path: 'a 2.bin', size: 256, read: async () => Uint8Array.from({length: 256}, (_, i) => i)}
  ]);
  const result = spawnSync(python, ['-I', '-c', `
import io, sys, zipfile
expected = {'a 1.txt': '🧊'.encode(), 'a 2.bin': bytes(range(256)), 'empty': b'', '展览/入口.html': b'abc'}
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    assert z.testzip() is None
    assert z.namelist() == list(expected)
    for info in z.infolist():
        assert info.compress_type == zipfile.ZIP_STORED
        assert info.flag_bits == 0x800
        assert info.date_time == (1980, 1, 1, 0, 0, 0)
        assert z.read(info) == expected[info.filename]
`], {input: bytes});
  assert.equal(result.status, 0, result.stderr?.toString());
});
