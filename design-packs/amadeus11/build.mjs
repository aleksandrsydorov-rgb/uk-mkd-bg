/**
 * Build Amadeus design pack (landing.js + theme.css with Tailwind utilities).
 * Usage: node design-packs/amadeus11/build.mjs
 */
import * as esbuild from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, 'dist');
mkdirSync(outDir, { recursive: true });

await esbuild.build({
  absWorkingDir: __dirname,
  entryPoints: [join(__dirname, 'src/entry.tsx')],
  outfile: join(outDir, 'landing.js'),
  bundle: true,
  format: 'iife',
  globalName: 'DomControlDesignBundle',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  alias: {
    react: join(__dirname, 'shims/react.js'),
    'react-dom': join(__dirname, 'shims/react-dom.js'),
    'react-dom/client': join(__dirname, 'shims/react-dom-client.js'),
    'react/jsx-runtime': join(__dirname, 'shims/jsx-runtime.js'),
    'react/jsx-dev-runtime': join(__dirname, 'shims/jsx-runtime.js'),
    'next/image': join(__dirname, 'shims/next-image.tsx'),
    'next/link': join(__dirname, 'shims/next-link.tsx'),
  },
  footer: {
    js: `
window.DomControlDesign = (typeof DomControlDesignBundle !== 'undefined' && DomControlDesignBundle.default)
  ? DomControlDesignBundle.default
  : DomControlDesignBundle;
`,
  },
});

const cssIn = join(__dirname, 'styles/input.css');
const cssOut = join(outDir, 'theme.css');
const tw = spawnSync(
  process.execPath,
  [
    join(__dirname, '../../node_modules/@tailwindcss/cli/dist/index.mjs'),
    '-i',
    cssIn,
    '-o',
    cssOut,
    '--minify',
  ],
  { stdio: 'inherit', cwd: __dirname },
);
if (tw.status !== 0) {
  // Fallback: npx
  const tw2 = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['--yes', '@tailwindcss/cli', '-i', cssIn, '-o', cssOut, '--minify'],
    { stdio: 'inherit', cwd: __dirname, shell: true },
  );
  if (tw2.status !== 0) {
    throw new Error('tailwindcss build failed for design-pack theme.css');
  }
}

if (!existsSync(cssOut) || readFileSync(cssOut, 'utf8').length < 1000) {
  throw new Error('theme.css missing or too small — Tailwind utilities not generated');
}

cpSync(join(__dirname, 'public'), join(outDir, 'public'), { recursive: true });
cpSync(join(__dirname, 'MANIFEST.json'), join(outDir, 'MANIFEST.json'));

const manifest = JSON.parse(readFileSync(join(outDir, 'MANIFEST.json'), 'utf8'));
if (!existsSync(join(outDir, manifest.entry))) {
  throw new Error(`missing entry ${manifest.entry}`);
}
const theme = readFileSync(cssOut, 'utf8');
const utilityHints = ['rounded-full', 'bg-\\[#1F586A\\]', 'flex', 'min-h-screen'];
for (const hint of ['rounded-full', 'flex', 'min-h-screen', '1F586A']) {
  if (!theme.includes(hint)) {
    console.warn(`warn: theme.css may be missing utility fragment: ${hint}`);
  }
}
writeFileSync(
  join(outDir, 'BUILD.txt'),
  `built ${new Date().toISOString()}\ntheme_bytes=${theme.length}\nlanding=${manifest.entry}\n`,
  'utf8',
);
console.log('design-pack amadeus11 →', outDir, `theme.css ${theme.length} bytes`);
