/* Sinh CSS và markup công cụ cá nhân cho phòng từ trang làm bài một mình.
   CHẠY LẠI KHI sửa CSS/HTML công cụ ở trang một mình:
   node features/study-room/sinh-ca-nhan.mjs
*/
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const room = dirname(fileURLToPath(import.meta.url));
const quiz = resolve(room, '../quiz');
const html = readFileSync(resolve(quiz, 'quiz.html'), 'utf8');
const files = ['quiz-preview.css', 'quiz-enhance.css', 'quiz-stationery.css', 'tailwind-quiz.css', 'quiz-touch.css'];
const keep = /(#qt-|\.qt-|#img-lightbox|\.qi-|#cat-meme|\.cat-meme)/;

// Bỏ qua chuỗi, comment và dấu phân cách trong ngoặc khi quét CSS.
function scan(s, start, delimiters) {
  let paren = 0, bracket = 0;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      if (end < 0) throw new Error('Comment CSS chưa đóng');
      i = end + 1;
    } else if (c === '"' || c === "'") {
      const quote = c;
      while (++i < s.length && s[i] !== quote) if (s[i] === '\\') i++;
    } else if (c === '\\') i++;
    else if (c === '(') paren++;
    else if (c === ')') paren--;
    else if (c === '[') bracket++;
    else if (c === ']') bracket--;
    else if (!paren && !bracket && delimiters.includes(c)) return i;
  }
  return s.length;
}
function uncomment(s) {
  return s.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    part => part.startsWith('/*') ? ' ' : part);
}
function split(s, delimiter) {
  const parts = [];
  let pos = 0;
  while (pos < s.length) {
    const end = scan(s, pos, delimiter);
    parts.push(s.slice(pos, end));
    pos = end + 1;
  }
  return parts;
}
function parse(s) {
  const nodes = [];
  let pos = 0;
  while (pos < s.length) {
    const open = scan(s, pos, '{;');
    if (open === s.length) break;
    if (s[open] === ';') { pos = open + 1; continue; }
    const head = uncomment(s.slice(pos, open)).trim();
    let depth = 1, end = open + 1;
    while (depth && end < s.length) {
      end = scan(s, end, '{}');
      if (end === s.length) throw new Error('Khối CSS chưa đóng');
      depth += s[end] === '{' ? 1 : -1;
      end++;
    }
    const body = s.slice(open + 1, end - 1);
    if (head) nodes.push({ head, body, children: /^@(media|supports|container|layer)\b/i.test(head) ? parse(body) : null });
    pos = end;
  }
  return nodes;
}
function declarations(body) {
  return split(uncomment(body), ';').map(part => {
    const colon = scan(part, 0, ':');
    return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
  }).filter(([name]) => name);
}
const roots = new Map(), dark = new Map(), ids = new Set(), used = new Set(), animations = [];
let ruleCount = 0;
const trees = files.map(file => parse(readFileSync(resolve(quiz, file), 'utf8')));
for (const tree of trees) for (const node of tree) {
  if (node.head === ':root' || node.head === 'html.theme-dark') {
    const target = node.head === ':root' ? roots : dark;
    for (const [name, value] of declarations(node.body)) if (name.startsWith('--')) target.set(name, value);
  }
}
function vars(value) {
  return [...value.matchAll(/\bvar\(\s*(--[\w-]+)/g)].map(m => m[1]);
}
function select(nodes) {
  const result = [];
  for (const node of nodes) {
    if (node.children) {
      const children = select(node.children);
      if (children.length) result.push({ ...node, children });
    } else if (/^@(?:-\w+-)?keyframes\b/i.test(node.head)) {
      result.push({ ...node, keyframes: true });
    } else if (!node.head.startsWith('@')) {
      const selectors = split(node.head, ',').map(s => s.trim())
        .filter(selector => {
        const match = keep.exec(selector);
        return match && !/(?:body[.:]|#quiz|\.quiz-)/.test(selector.slice(0, match.index));
      });
      if (!selectors.length) continue;
      for (const selector of selectors) for (const match of selector.matchAll(/#([\w-]+)/g)) ids.add('#' + match[1]);
      const decls = declarations(node.body);
      const local = new Set(decls.filter(([name]) => name.startsWith('--')).map(([name]) => name));
      for (const [name, value] of decls) {
        for (const variable of vars(value)) if (!local.has(variable)) used.add(variable);
        if (/^(?:-\w+-)?animation(?:-name)?$/i.test(name)) animations.push(value);
      }
      ruleCount++;
      result.push({ ...node, head: selectors.join(', ') });
    }
  }
  return result;
}
const selected = trees.map(select);
for (const name of used) for (const value of [roots.get(name), dark.get(name)]) {
  if (value) for (const dep of vars(value)) used.add(dep);
}
const scope = [...ids].join(', ');
function varBlock(prefix, values) {
  const entries = [...used].filter(name => values.has(name)).map(name => `  ${name}: ${values.get(name)};`);
  return entries.length && scope ? `${prefix}:where(${scope}) {\n${entries.join('\n')}\n}\n` : '';
}
function render(nodes) {
  return nodes.map(node => {
    if (node.children) {
      const inner = render(node.children);
      return inner ? `${node.head} {\n${inner}}\n` : '';
    }
    if (node.keyframes) {
      const name = node.head.match(/^@(?:-\w+-)?keyframes\s+([^\s{]+)/i)?.[1];
      if (!name || !animations.some(value => value.split(/[^\w-]+/).includes(name))) return '';
      ruleCount++;
    }
    return `${node.head} {${node.body}}\n`;
  }).join('');
}
const css = '/* SINH TỰ ĐỘNG bởi sinh-ca-nhan.mjs — đừng sửa tay */\n' +
  varBlock('', roots) + varBlock('html.theme-dark ', dark) + selected.map(render).join('');
const start = html.search(/<div\b[^>]*\bid=["']img-lightbox["'][^>]*>/i);
if (start < 0) throw new Error('Không tìm thấy img-lightbox');
const tags = /<\/?div\b[^>]*>/gi;
tags.lastIndex = start;
let depth = 0, end = -1, tag;
while ((tag = tags.exec(html))) {
  depth += /^<\//.test(tag[0]) ? -1 : 1;
  if (!depth) { end = tags.lastIndex; break; }
}
if (end < 0) throw new Error('img-lightbox chưa đóng');
const markup = `/* SINH TỰ ĐỘNG bởi sinh-ca-nhan.mjs — đừng sửa tay */\nconst HTML = { 'img-lightbox': ${JSON.stringify(html.slice(start, end))} };\nexport function ensureMarkup(id) { let el = document.getElementById(id); if (el) return el; const t = document.createElement('template'); t.innerHTML = HTML[id].trim(); el = t.content.firstElementChild; document.body.appendChild(el); return el; }\n`;
writeFileSync(resolve(room, 'ca-nhan.css'), css);
writeFileSync(resolve(room, 'ca-nhan-markup.js'), markup);
console.log(`${ruleCount} rule / ${[...used].filter(name => roots.has(name) || dark.has(name)).length} biến / ${Buffer.byteLength(css) + Buffer.byteLength(markup)} byte`);

