const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root,'artifacts/test'),{recursive:true});
for (const name of ['UnitConfig','Simulation','PrologueFlow','MapViewport','CampaignProgress','SummonGesture','UnitInfo']) {
const source = fs.readFileSync(path.join(root,`game/assets/scripts/core/${name}.ts`),'utf8');
fs.writeFileSync(path.join(root,`artifacts/test/${name}.cjs`),ts.transpileModule(source,{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS},
}).outputText.replace(/require\("\.\/([^"/]+)"\)/g,'require("./$1.cjs")'));
}
const result=spawnSync(process.execPath,['--test','tests/simulation.test.cjs','tests/combat.test.cjs','tests/prologue.test.cjs','tests/farm-map.test.cjs','tests/skeleton.test.cjs','tests/campaign-remains.test.cjs','tests/soldier.test.cjs','tests/editor.test.cjs','tests/unit-interaction.test.cjs','tests/town.test.cjs'],{cwd:root,stdio:'inherit'});
process.exitCode=result.status ?? 1;
