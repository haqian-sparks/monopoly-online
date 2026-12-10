const fs = require('fs');
const css = fs.readFileSync('public/style.css', 'utf8');
let depth = 0, line = 1;
for (let i = 0; i < css.length; i++) {
  const c = css[i];
  if (c === '\n') line++;
  if (c === '{') depth++;
  if (c === '}') { depth--; if (depth < 0) { console.log('extra } at line', line); depth = 0; } }
}
console.log('final depth', depth, 'lines', line);

// 找出 480 块在文件里的位置，检查它前面的深度
const idx = css.indexOf('@media (max-width: 480px)');
let d2 = 0;
for (let i = 0; i < idx; i++) { if (css[i] === '{') d2++; if (css[i] === '}') d2--; }
console.log('depth before 480 media:', d2);