// Optional integration check. Performs only public, read-only queries.
// Run with: node tests/check-live-providers.mjs
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const directory = await mkdtemp(path.join(tmpdir(), 'funboy-live-check-'));
try {
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
  for (const name of ['config', 'types', 'codec', 'rpc', 'explorer', 'trace', 'aave']) {
    const source = await readFile(new URL(`../lib/chain/${name}.ts`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText
      .replace(/from ['"](.\/[^'".]+)['"]/g, "from '$1.js'");
    await writeFile(path.join(directory, `${name}.js`), compiled);
  }
  const { readAave } = await import(pathToFileURL(path.join(directory, 'aave.js')));
  const { traceAddress } = await import(pathToFileURL(path.join(directory, 'trace.js')));
  const output = { checkedAt: new Date().toISOString() };
  try {
    output.aave = await readAave(new URLSearchParams('fromBlock=26300930&toBlock=26300965'));
    console.log(JSON.stringify({ aave: { mode: output.aave.mode, block: output.aave.block, position: output.aave.position, blacklist: output.aave.blacklist, reserves: output.aave.reserves, events: output.aave.events, coverage: output.aave.coverage, warnings: output.aave.warnings } }, null, 2));
  } catch (error) { output.aaveError = error.message; console.log(JSON.stringify({ aaveError: error.message })); }
  try {
    output.trace = await traceAddress(new URLSearchParams('fromBlock=26300942&toBlock=26301130&depth=3'));
    console.log(JSON.stringify({ trace: { mode: output.trace.mode, coverage: output.trace.coverage, nodes: output.trace.nodes, edges: output.trace.edges, warnings: output.trace.warnings } }, null, 2));
  } catch (error) { output.traceError = error.message; console.log(JSON.stringify({ traceError: error.message })); }
  if (process.env.CHAIN_SMOKE_OUTPUT) await writeFile(process.env.CHAIN_SMOKE_OUTPUT, JSON.stringify(output, null, 2));
  if (output.aaveError || output.traceError) process.exitCode = 1;
} finally { await rm(directory, { recursive: true, force: true }); }
