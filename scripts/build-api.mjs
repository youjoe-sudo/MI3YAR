import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';

mkdirSync('server-dist', { recursive: true });
await build({
  entryPoints: ['server/src/app.ts'],
  outfile: 'server-dist/bundle.mjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  external: ['pg', '@electric-sql/pglite', 'express', 'cookie-parser', 'zod'],
  logLevel: 'info',
});
