// Construye la página: junta el código de React (src/) en dist/ con un nombre de archivo que cambia cuando cambia el contenido.
//   npm run build   → dist/ listo para que lo sirva el servidor
//   npm run dev     → lo reconstruye cada vez que guardas un archivo (después, recarga el navegador)
import * as esbuild from 'esbuild';
import { rmSync, mkdirSync, readFileSync, writeFileSync, cpSync, existsSync } from 'node:fs';

const vigilar = process.argv.includes('--watch');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets', { recursive: true });
if (existsSync('public')) cpSync('public', 'dist', { recursive: true });

function escribirIndice(meta) {
  const salidas = Object.keys(meta.outputs).map((s) => s.replace(/^dist\//, ''));
  const css = salidas.filter((s) => s.endsWith('.css')), js = salidas.filter((s) => s.endsWith('.js'));
  const activos = css.map((f) => '<link rel="stylesheet" href="/' + f + '">').concat(js.map((f) => '<script type="module" src="/' + f + '"></script>')).join('\n');
  writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replace('<!--ACTIVOS-->', activos));
}

const opciones = {
  entryPoints: { app: 'src/main.jsx' },
  bundle: true, outdir: 'dist/assets', entryNames: '[name]-[hash]', format: 'esm', target: 'es2020',
  jsx: 'automatic', minify: !vigilar, sourcemap: vigilar ? 'inline' : false, metafile: true, logLevel: 'info',
  define: { 'process.env.NODE_ENV': vigilar ? '"development"' : '"production"' },
  loader: { '.css': 'css' }
};

if (vigilar) {
  // esbuild vuelve a construir al guardar un archivo; después de cada construcción se escribe el índice con los nombres nuevos
  const ctx = await esbuild.context({ ...opciones, plugins: [{ name: 'indice', setup(b) { b.onEnd((r) => { if (r.metafile) escribirIndice(r.metafile); }); } }] });
  await ctx.watch();
  console.log('Vigilando src/… (Ctrl+C para parar). Tras cada cambio, recarga el navegador.');
} else {
  const r = await esbuild.build(opciones);
  escribirIndice(r.metafile);
}
