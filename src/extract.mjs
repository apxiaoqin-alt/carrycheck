/**
 * Discover literal dependencies without evaluating the input or building a DOM.
 * All offsets in sublanguages point back into the outer file, including the
 * source of an inline module. Large embedded payloads are opaque to the audit.
 */
export function extract(text, kind) {
  const refs = [], notes = [], mappings = new Map(), warned = new Set();
  let base = null, baseLine;

  // Requests arrive in source order. Keep just the next break, even for large
  // files, and only rewind in the uncommon case of an out-of-order request.
  const breaks = /\r\n?|\n/g;
  let line = 1, start = 0, next = breaks.exec(text);
  function lineAt(at) {
    if (at < start) {
      breaks.lastIndex = start = 0;
      line = 1;
      next = breaks.exec(text);
    }
    while (next && next.index < at) {
      start = breaks.lastIndex;
      line++;
      next = breaks.exec(text);
    }
    return line;
  }
  function compact(url) {
    return url.length > 4096 && /^data:/i.test(url) ? 'data:' : url;
  }
  function add(value, at, via) {
    const url = compact(value.trim());
    if (!url) return;
    if (refs.length >= 250000) throw new RangeError('More than 250,000 references in one file');
    refs.push({ url, line: lineAt(at), via });
  }
  function dynamic(via, at) {
    if (warned.has(via)) return;
    warned.add(via);
    notes.push({ code: 'DYNAMIC', line: lineAt(at), detail: via });
  }

  // Quoted strings in CSS and JavaScript share the same delimiter escape
  // rule. Use indexOf so base64 values do not require one token per byte.
  function quoteEnd(s, pos) {
    let end = pos;
    while ((end = s.indexOf(s[pos], end + 1)) !== -1) {
      let back = end;
      while (s[back - 1] === '\\') back--;
      if ((end - back) % 2 === 0) return end;
    }
    return s.length;
  }
  function skipBlock(s, pos, marker) {
    const end = s.indexOf(marker, pos);
    return end < 0 ? s.length : end + marker.length;
  }

  function css(s, offset) {
    let i = 0, importing = false;
    const word = /[-\w]+/y;
    function space() {
      while (i < s.length) {
        if (/\s/.test(s[i])) i++;
        else if (s.startsWith('/*', i)) i = skipBlock(s, i + 2, '*/');
        else break;
      }
    }
    function decode(value) {
      return value.replace(/\\([0-9a-f]{1,6}\s?|\r\n?|[\s\S])/gi, (_, esc) =>
        /^[0-9a-f]/i.test(esc) ? codePoint(parseInt(esc, 16)) : esc.trim() || (esc === ' ' ? ' ' : ''));
    }
    while (i < s.length) {
      space();
      if (i >= s.length) break;
      const at = i;
      if (s[i] === '@') {
        word.lastIndex = ++i;
        importing = word.exec(s)?.[0].toLowerCase() === 'import';
        if (importing) i = word.lastIndex;
        continue;
      }
      word.lastIndex = i;
      const token = word.exec(s);
      if (token) {
        i = word.lastIndex;
        space();
      }
      const isURL = token?.[0].toLowerCase() === 'url' && s[i] === '(';
      if (isURL) {
        i++;
        space();
      }
      if (s[i] === '"' || s[i] === "'") {
        const end = quoteEnd(s, i);
        if (isURL || (importing && !token)) {
          add(decode(s.slice(i + 1, end)), offset + at, importing ? 'css:import' : 'css:url');
        }
        i = end + 1;
      } else if (isURL) {
        const begin = i;
        while (i < s.length && s[i] !== ')') i += s[i] === '\\' ? 2 : 1;
        const raw = s.slice(begin, i).trim();
        if (/^var\(/i.test(raw)) dynamic('css:url', offset + at);
        else add(decode(raw), offset + at, importing ? 'css:import' : 'css:url');
      } else if (!token) i++;
      importing = false;
    }
  }

  function decodeJS(raw) {
    const escapes = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', 0: '\0' };
    return raw.replace(/\\(u\{[\da-f]{1,6}\}|u[\da-f]{4}|x[\da-f]{2}|\r\n?|[\s\S])/gi, (_, esc) => {
      if (/^[\r\n]/.test(esc)) return '';
      if (esc.length > 1) return codePoint(parseInt(esc.slice(esc[1] === '{' ? 2 : 1), 16));
      return escapes[esc] ?? esc;
    });
  }

  // Small lexical scanner, deliberately not a JS interpreter. A string token
  // carries source bounds so unrelated inline data is never decoded or copied.
  function* jsTokens(s) {
    const token = /\s+|\/\/[^\r\n]*|\/\*|[\w$]+|./sy;
    let prior = '', match;
    while ((match = token.exec(s))) {
      const t = match[0], at = match.index;
      if (/\s/.test(t[0]) || t.startsWith('//')) continue;
      if (t === '/*') {
        token.lastIndex = skipBlock(s, at + 2, '*/');
        continue;
      }
      if (t === '"' || t === "'" || t === '`') {
        const end = quoteEnd(s, at);
        token.lastIndex = end + 1;
        const computed = t === '`' && s.slice(at + 1, end).includes('${');
        prior = 'literal';
        yield { t: computed ? 'template' : 'literal', at, end };
      } else if (t === '/' && /^(?:|[({\[=,;:!?&|]|return|throw|case)$/.test(prior)) {
        let cls = false, i = at + 1;
        while (i < s.length && s[i] !== '\n' && s[i] !== '\r') {
          if (s[i] === '\\') i++;
          else if (s[i] === '[') cls = true;
          else if (s[i] === ']') cls = false;
          else if (s[i] === '/' && !cls) { i++; break; }
          i++;
        }
        token.lastIndex = i;
        prior = 'regexp';
        yield { t: prior, at };
      } else {
        prior = t;
        yield { t, at };
      }
    }
  }
  function js(s, offset) {
    // Bounded lookahead for a nested new URL("…", import.meta.url).
    const stream = jsTokens(s), queue = [];
    const peek = n => queue[n]?.t;
    const recent = [];
    let scriptArgAt;
    const moduleBase = i => peek(i) === ',' && peek(i + 1) === 'import'
      && peek(i + 2) === '.' && peek(i + 3) === 'meta' && peek(i + 4) === '.'
      && peek(i + 5) === 'url' && (peek(i + 6) === ')' || peek(i + 6) === ',');
    for (;;) {
      while (queue.length < 13) {
        const item = stream.next();
        if (item.done) break;
        queue.push(item.value);
      }
      if (!queue.length) break;
      const t = peek(0), at = queue[0].at + offset;
      const call = peek(1) === '(';
      const prev = recent.at(-1);
      let via, arg = 2;
      // A worker can request any number of files in one importScripts call.
      // Advance a cursor between literal arguments instead of buffering them.
      if (t === 'importScripts' && call && prev !== 'function') scriptArgAt = queue[2]?.at;
      if (queue[0].at === scriptArgAt && t !== ')') {
        if (t === 'literal' && queue[0].end !== undefined && (peek(1) === ',' || peek(1) === ')')) {
          add(decodeJS(s.slice(queue[0].at + 1, queue[0].end)), at, 'js:importScripts');
        } else dynamic('js:importScripts', at);
        scriptArgAt = peek(1) === ',' ? queue[2]?.at : undefined;
      }
      if (prev === '.' && t === 'src' && peek(1) === '=' && peek(2) !== '=') {
        const a = queue[2], after = queue[3];
        const literal = a?.t === 'literal' && a.end !== undefined;
        const complete = literal && (!after || /^[,;)\]}]$/.test(after.t) ||
          (/^\w/.test(after.t) && /[\n\r]/.test(s.slice(a.end + 1, after.at))));
        // A nested new URL(..., import.meta.url) is traced by the URL rule below.
        const moduleURL = peek(2) === 'new' && peek(3) === 'URL' && peek(4) === '(' && moduleBase(6);
        if (complete) add(decodeJS(s.slice(a.at + 1, a.end)), offset + a.at, 'js:src');
        else if (!moduleURL) dynamic('js:src', at);
      }
      if ((t === 'import' || t === 'from') && prev !== '.' && queue[1]?.end !== undefined) {
        via = 'js:import';
        arg = 1;
      } else if (call) {
        if (t === 'import' && prev !== '.') via = 'js:import';
        if (t === 'fetch' && prev !== 'function') via = 'js:fetch';
        if (prev === 'new' && (t === 'Worker' || t === 'SharedWorker')) via = 'js:worker';
        if (prev === '.' && (t === 'load' || t === 'loadAsync')) via = 'js:load';
        if (prev === 'new' && t === 'URL' && moduleBase(3)) {
          const outer = recent.at(-2) === '(' ? recent.at(-3) : null;
          if (outer === 'Worker' || outer === 'SharedWorker') via = 'js:worker-url';
          else if (outer === 'fetch') via = 'js:fetch-url';
          else via = 'js:url';
        }
      }
      if (via) {
        const nestedURL = peek(2) === 'new' && peek(3) === 'URL' && peek(4) === '(';
        const loader = via === 'js:load' && recent.some(t => /loader$/i.test(t));
        const a = queue[arg];
        if (a?.end !== undefined && a.t === 'literal' && (arg === 1 || peek(3) === ')' || peek(3) === ',')) {
          const url = decodeJS(s.slice(a.at + 1, a.end));
          if (via !== 'js:load' || loader || /^(?:data:|https?:)|\.[a-z0-9]{1,10}(?:[?#]|$)/i.test(url)) {
            add(url, offset + a.at, via);
          }
        } else if (nestedURL && moduleBase(6)) {
          // The inner URL is handled on its own iteration, relative to the module.
        } else if (nestedURL && queue[5]?.end !== undefined && peek(5) === 'literal'
            && (peek(6) === ')' || peek(6) === ',')) {
          const url = decodeJS(s.slice(queue[5].at + 1, queue[5].end));
          if (/^[a-z][a-z0-9+.-]*:/i.test(url)) add(url, offset + queue[5].at, via);
          else dynamic(via, at);
        } else if ((via !== 'js:load' || loader) && peek(2) !== ')') {
          dynamic(via, at);
        }
      }
      recent.push(queue.shift().t);
      if (recent.length > 4) recent.shift();
    }
  }

  function codePoint(value) {
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)
      ? String.fromCodePoint(value) : '\uFFFD';
  }
  function entities(value) {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
      colon: ':', sol: '/', period: '.', num: '#', quest: '?', equals: '=', percnt: '%' };
    return value.replace(/&(#x[\da-f]{1,8}|#\d{1,9}|[a-z]{2,10});/gi, (full, name) => {
      if (name[0] !== '#') return Object.hasOwn(named, name) ? named[name] : full;
      return codePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    });
  }

  function srcset(value, at, via) {
    // Commas inside a URL (notably a data URI) belong to the URL. Descriptors
    // end at the next comma, while a trailing comma ends a URL with no hint.
    const pieces = /[^\s,]\S*/g;
    let match;
    while ((match = pieces.exec(value))) {
      const raw = match[0];
      let end = raw.length;
      while (raw[end - 1] === ',') end--;
      add(raw.slice(0, end), at + match.index, via);
      if (end === raw.length) {
        const comma = value.indexOf(',', pieces.lastIndex);
        if (comma === -1) break;
        pieces.lastIndex = comma + 1;
      }
    }
  }
  function importMap(s, at) {
    try {
      const map = JSON.parse(s);
      if (map.scopes) dynamic('importmap scopes', at);
      for (const [key, val] of Object.entries(map.imports ?? {})) {
        if (key && typeof val === 'string' && !mappings.has(key)) mappings.set(key, compact(val));
      }
    } catch {
      dynamic('invalid importmap', at);
    }
  }
  function markup() {
    const open = /<!--|<([a-z][^\s/>]*)/gi;
    const attr = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
    const closes = /<\/(script|style|textarea|title|xmp|iframe)(?=[\s/>])/gi;
    let match;
    while ((match = open.exec(text))) {
      if (!match[1]) {
        open.lastIndex = skipBlock(text, open.lastIndex, '-->');
        continue;
      }
      const tag = match[1].toLowerCase(), attrs = new Map();
      let i = open.lastIndex;
      while (i < text.length && text[i] !== '>') {
        if (/[\s/]/.test(text[i])) { i++; continue; }
        attr.lastIndex = i;
        const result = attr.exec(text);
        if (!result) { i++; continue; }
        i = attr.lastIndex;
        const name = result[1].toLowerCase();
        if (attrs.has(name)) continue;
        const raw = result[2] ?? result[3] ?? result[4] ?? '';
        const pos = i - raw.length - (result[2] != null || result[3] != null ? 1 : 0);
        attrs.set(name, { value: entities(raw), pos });
      }
      open.lastIndex = i + 1;
      const get = key => attrs.get(key)?.value.trim().toLowerCase() ?? '';
      const type = get('type').split(';')[0].trim();
      for (const [name, { value, pos }] of attrs) {
        const via = tag + '[' + name + ']';
        if (name === 'style' || /^(?:fill|stroke|filter|mask|clip-path|cursor)$/.test(name)) {
          css(value, pos);
        } else if (tag === 'base' && name === 'href' && base == null) {
          base = value.trim();
          baseLine = lineAt(pos);
        } else if (tag === 'model-viewer' && /^(?:src|ios-src|poster|environment-image|skybox-image)$/.test(name)) {
          if (name !== 'environment-image' || !/^(?:neutral|legacy)$/.test(get(name))) add(value, pos, via);
        } else if (tag === 'link' && name === 'href') {
          const rel = get('rel').split(/\s+/).find(k =>
            /^(?:stylesheet|icon|preload|modulepreload|manifest|apple-touch-icon|mask-icon)$/.test(k));
          if (rel) add(value, pos, 'link[' + rel + ']');
        } else if ((name === 'srcset' && (tag === 'img' || tag === 'source'))
            || (name === 'imagesrcset' && tag === 'link')) srcset(value, pos, via);
        else if (name === 'src' && (/^(?:img|script|audio|video|source|track|embed|iframe)$/.test(tag)
            || (tag === 'input' && type === 'image'))) {
          add(value, pos, tag === 'script' && type === 'module' ? 'script[module]' : via);
        } else if ((tag === 'video' && name === 'poster') || (tag === 'object' && name === 'data')
            || (/^(?:image|feimage|use|script)$/.test(tag) && /^(?:xlink:)?href$/.test(name))) {
          add(value, pos, via);
        }
      }
      if (!/^(?:script|style|textarea|title|xmp|iframe)$/.test(tag)) continue;
      if (kind === 'svg' && text[i - 1] === '/') continue;
      const begin = open.lastIndex;
      closes.lastIndex = begin;
      let end;
      do { end = closes.exec(text); } while (end && end[1].toLowerCase() !== tag);
      open.lastIndex = end ? closes.lastIndex : text.length;
      const body = text.slice(begin, end?.index ?? text.length);
      if (tag === 'style') css(body, begin);
      if (tag !== 'script' || attrs.has('src')) continue;
      if (type === 'importmap') importMap(body, begin);
      else if (!type || type === 'module' || /^(?:application|text)\/(?:java|ecma)script$/.test(type)) {
        js(body, begin);
      }
    }
  }
  function gltf() {
    try {
      const doc = JSON.parse(text);
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error();
      const locations = /"uri"\s*:\s*"/g;
      for (const key of Object.keys(doc)) {
        if (key !== 'buffers' && key !== 'images') continue;
        if (!Array.isArray(doc[key])) throw new Error();
        for (const entry of doc[key]) {
          if (entry?.uri === undefined) continue; // e.g. an embedded bufferView
          if (typeof entry.uri !== 'string') throw new Error();
          add(entry.uri, locations.exec(text)?.index ?? 0, key === 'images' ? 'gltf:image' : 'gltf:buffer');
        }
      }
    } catch (error) {
      if (error instanceof RangeError) throw error;
      notes.push({ code: 'INVALID_GLTF', line: 1, detail: 'Expected JSON glTF with valid resource lists' });
    }
  }

  if (kind === 'html' || kind === 'svg') markup();
  if (kind === 'css') css(text, 0);
  if (kind === 'js') js(text, 0);
  if (kind === 'gltf') gltf();
  const result = { refs, base, notes };
  if (baseLine !== undefined) result.baseLine = baseLine;
  if (mappings.size) result.importMap = Object.fromEntries(mappings);
  return result;
}
