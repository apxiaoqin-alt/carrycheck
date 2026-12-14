// Classic ZIP, STORE method. All unspecified header fields stay zero.
const ZIP_LIMIT = 256 * 1024 * 1024;
const LOCAL = 30, CENTRAL = 46, END = 22;
const utf8 = new TextEncoder();
const device = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;
const forbidden = /[<>:"\\|?*\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u;

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n >>> 0;
});

function crc32(bytes) {
  let n = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) n = (n >>> 8) ^ crcTable[(n ^ bytes[i]) & 255];
  return (n ^ 0xffffffff) >>> 0;
}

// A trie catches file/directory conflicts and aliased parent directories as
// well as duplicate filenames. Never rewrite a path that HTML depends on.
function archiveName(path, tree) {
  if (typeof path !== 'string' || !path || forbidden.test(path)) {
    throw new Error('Invalid ZIP path: ' + JSON.stringify(path));
  }
  const name = utf8.encode(path);
  if (name.length > 0xffff) throw new RangeError('ZIP path exceeds 65,535 bytes');
  const parts = path.split('/');
  for (const [i, part] of parts.entries()) {
    if (!part || /[. ]$/.test(part) || device.test(part) || utf8.encode(part).length > 255) {
      throw new Error('Unsafe ZIP path: ' + JSON.stringify(path));
    }
    const key = part.normalize('NFC').toUpperCase().normalize('NFC');
    const last = i === parts.length - 1;
    const found = tree.get(key);
    if (found && (found.part !== part || last || !found.children)) {
      throw new Error('Conflicting ZIP paths: ' + JSON.stringify([found.path, path]));
    }
    if (!found) tree.set(key, {part, path, children: last ? null : new Map()});
    tree = tree.get(key).children;
  }
  return name;
}

async function readBytes(file) {
  const data = await file.read();
  if (!(data instanceof Uint8Array)) throw new TypeError('Expected bytes for ' + file.path);
  return data;
}

/**
 * Write a reproducible ZIP from {path, read, size?} files. When byte sizes are
 * supplied, only one input at a time needs to be held alongside the output.
 * Paths are relative to the bundle root and use forward slashes.
 * @returns {Promise<Uint8Array>}
 */
export async function makeZip(files) {
  if (!Array.isArray(files)) throw new TypeError('Expected an array of files');
  // 0xffff can mark a ZIP64 archive. Stay below that sentinel.
  if (files.length >= 0xffff) throw new RangeError('ZIP exceeds 65,534 files');
  const tree = new Map();
  let total = END;
  function reserve(n) {
    total += n;
    if (total > ZIP_LIMIT) throw new RangeError('ZIP exceeds 256 MiB including headers');
  }
  const entries = files.map(file => {
    if (typeof file?.read !== 'function') throw new TypeError('Expected a file reader');
    const {path, size} = file;
    const name = archiveName(path, tree);
    if (size != null && (!Number.isSafeInteger(size) || size < 0)) {
      throw new RangeError('Invalid byte size for ' + path);
    }
    reserve(LOCAL + CENTRAL + 2 * name.length + (size ?? 0));
    return {file, path, name, size};
  });
  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  for (const entry of entries) {
    if (entry.size != null) continue;
    const data = await readBytes(entry.file);
    reserve(data.length);
    entry.size = data.length;
    entry.snapshot = new Uint8Array(data);
  }

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const u16 = (at, value) => view.setUint16(at, value, true);
  const u32 = (at, value) => view.setUint32(at, value, true);
  let pos = 0;
  for (const entry of entries) {
    const {name, size} = entry;
    const data = entry.snapshot ?? await readBytes(entry.file);
    if (data.length !== size) throw new Error('File size changed: ' + entry.path);
    entry.offset = pos;
    u32(pos, 0x04034b50);
    u16(pos + 4, 20);          // version needed: 2.0
    u16(pos + 6, 0x0800);      // UTF-8 file name
    u16(pos + 12, 0x0021);     // 1980-01-01 00:00:00, DOS epoch
    u32(pos + 18, size);
    u32(pos + 22, size);
    u16(pos + 26, name.length);
    out.set(name, pos + LOCAL);
    const start = pos + LOCAL + name.length;
    out.set(data, start);
    u32(pos + 14, crc32(out.subarray(start, start + size)));
    pos = start + size;
    entry.snapshot = null;
  }

  const directory = pos;
  for (const {name, offset} of entries) {
    u32(pos, 0x02014b50);
    u16(pos + 4, 20);          // MS-DOS, version 2.0
    // Fields from version-needed through extra-length match the local header.
    out.set(out.subarray(offset + 4, offset + LOCAL), pos + 6);
    u32(pos + 42, offset);
    out.set(name, pos + CENTRAL);
    pos += CENTRAL + name.length;
  }
  u32(pos, 0x06054b50);
  u16(pos + 8, entries.length);
  u16(pos + 10, entries.length);
  u32(pos + 12, pos - directory);
  u32(pos + 16, directory);
  return out;
}
