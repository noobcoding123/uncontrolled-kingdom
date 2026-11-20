const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root,'game/assets/scripts/core/Simulation.ts'),'utf8');
fs.mkdirSync(path.join(root,'artifacts/test'),{recursive:true});
fs.writeFileSync(path.join(root,'artifacts/test/Simulation.cjs'),ts.transpileModule(source,{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS},
}).outputText);
const result=spawnSync(process.execPath,['--test','tests/simulation.test.cjs'],{cwd:root,stdio:'inherit'});
process.exitCode=result.status ?? 1;
