/**
 * Build Amadeus design pack browser bundle (excluded from universal Docker image).
 * Usage: node design-packs/amadeus11/build.mjs
 */
import * as esbuild from 'esbuild';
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

cpSync(join(__dirname, 'theme.css'), join(outDir, 'theme.css'));
cpSync(join(__dirname, 'public'), join(outDir, 'public'), { recursive: true });
cpSync(join(__dirname, 'MANIFEST.json'), join(outDir, 'MANIFEST.json'));

const manifest = JSON.parse(readFileSync(join(outDir, 'MANIFEST.json'), 'utf8'));
if (!existsSync(join(outDir, manifest.entry))) {
  throw new Error(`missing entry ${manifest.entry}`);
}
writeFileSync(join(outDir, 'BUILD.txt'), `built ${new Date().toISOString()}\n`, 'utf8');
console.log('design-pack amadeus11 →', outDir);
