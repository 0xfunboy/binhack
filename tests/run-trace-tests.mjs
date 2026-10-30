import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const directory = await mkdtemp(path.join(tmpdir(), 'funboy-chain-tests-'));
try {
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  for (const name of ['config', 'types', 'codec', 'rpc', 'explorer', 'trace', 'http', 'aave']) {
    const source = await readFile(new URL(`../lib/chain/${name}.ts`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
      .replace(/from ['"](.\/[^'".]+)['"]/g, "from '$1.js'");
    await writeFile(path.join(directory, `${name}.js`), compiled);
  }
  const result = spawnSync(process.execPath, [new URL('./trace.test.mjs', import.meta.url).pathname], { stdio: 'inherit', env: { ...process.env, TRACE_TEST_BUILD: directory } });
  process.exitCode = result.status || 0;
} finally { await rm(directory, { recursive: true, force: true }); }
