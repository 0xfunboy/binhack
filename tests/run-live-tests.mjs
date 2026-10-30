import { mkdtemp, readFile, writeFile, rm, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const directory = await mkdtemp(path.join(tmpdir(), 'funboy-live-tests-'));
try {
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  for (const group of ['chain', 'live']) {
    await mkdir(path.join(directory, group));
    for (const name of await readdir(new URL(`../lib/${group}/`, import.meta.url))) {
      if (!/\.(ts|json)$/.test(name) || ['persistence.ts', 'persisted.ts'].includes(name)) continue;
      const source = await readFile(new URL(`../lib/${group}/${name}`, import.meta.url), 'utf8');
      if (name.endsWith('.json')) { await writeFile(path.join(directory, group, `${name}.js`), `export default ${source};`); continue; }
      const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
        .replace(/from ['"](\.{1,2}\/[^'"]+)['"]/g, (_, target) => `from '${target}.js'`);
      await writeFile(path.join(directory, group, name.replace(/\.ts$/, '.js')), compiled);
    }
  }
  // The same compact, recorded first-paint baseline used by the Worker and browser.
  await mkdir(path.join(directory, 'data'));
  for (const name of await readdir(new URL('../lib/data/', import.meta.url))) if (name.startsWith('known-') && name.endsWith('.json')) {
    const data = await readFile(new URL(`../lib/data/${name}`, import.meta.url), 'utf8');
    await writeFile(path.join(directory, 'data', `${name}.js`), `export default ${data};`);
  }
  const baselineSource = await readFile(new URL('../lib/known-baseline.ts', import.meta.url), 'utf8');
  const baselineCompiled = ts.transpileModule(baselineSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
    .replace(/from ['"](\.{1,2}\/[^'"]+)['"]/g, (_, target) => `from '${target}.js'`).replace(/ with \{ type: ['"]json['"] \}/g, '');
  await writeFile(path.join(directory, 'known-baseline.js'), baselineCompiled);
  const live = process.argv.includes('--live');
  const args = live ? ['--use-env-proxy', new URL('./check-live-upgrade.mjs', import.meta.url).pathname] : [new URL('./live.test.mjs', import.meta.url).pathname];
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, LIVE_TEST_BUILD: directory } });
  process.exitCode = result.status || 0;
} finally { await rm(directory, { recursive: true, force: true }); }
