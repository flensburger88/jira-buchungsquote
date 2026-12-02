import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

// Cache-Busting: Versionsparameter an bundle.js/style.css, sonst lädt der Browser nach einem Deploy alte Stände
const v = Date.now().toString(36);

for (const name of ['gadget', 'admin']) {
  await build({
    entryPoints: [`ui/${name}.js`],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2020',
    outfile: `static/${name}/bundle.js`,
  });
  const p = `static/${name}/index.html`;
  const html = readFileSync(p, 'utf8')
    .replace(/\.\/bundle\.js(\?v=[\w]+)?/, `./bundle.js?v=${v}`)
    .replace(/\.\/style\.css(\?v=[\w]+)?/, `./style.css?v=${v}`);
  writeFileSync(p, html);
}
console.log(`UI gebaut (v=${v})`);
