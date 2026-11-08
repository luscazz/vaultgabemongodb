// Roda todos os testes (npm test). Os bancos sao criados em memoria:
// PostgreSQL do T1 (PGlite) e MongoDB (mongodb-memory-server). Nenhum banco
// real e usado.
//   migracao.mjs      a migracao leva todos os dados e as regras continuam valendo
//   equivalencia.mjs  cada consulta da aplicacao da o mesmo resultado nos dois bancos
//   api.mjs           as rotas da API respondem certo com o MongoDB
//   buscas            as 8 buscas do relatorio dao o mesmo resultado nos dois bancos
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SUITES = ['migracao.mjs', 'equivalencia.mjs', 'api.mjs', '../database/buscas_t3/executar.mjs'];
let falhou = false;

for (const suite of SUITES) {
  console.log(`\n=== ${suite.replace('../database/', '')} ===`);
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(suite, import.meta.url))], { stdio: 'inherit' });
  if (r.status !== 0) falhou = true;
}

console.log(falhou ? '\nHA TESTES FALHANDO' : '\nTODOS OS TESTES PASSARAM');
process.exitCode = falhou ? 1 : 0;
