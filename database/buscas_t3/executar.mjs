// Roda as 8 buscas nas duas versoes e mostra os resultados lado a lado:
// SQL no PostgreSQL do T1 e MongoDB nos dados migrados (os dois bancos em
// memoria, sem internet). Termina com erro se algum resultado for diferente.
//
// Uso: npm run buscas
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { abrirOrigem, migrar } from '../migrar.mjs';
import { limpar } from '../../src/consultas/apoio.js';
import { BUSCAS, executarMongo } from './buscas.mjs';

// Mesmo valor nos dois bancos? (numeros comparados como numero)
const valor = (v) => (v !== null && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v);
const linha = (l) => Object.keys(l).sort().map((k) => [k, valor(l[k])]);
const iguais = (a, b) => JSON.stringify(a.map(linha)) === JSON.stringify(b.map(linha));

export async function rodarBuscas() {
  const servidor = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const cliente = new MongoClient(servidor.getUri());
  await cliente.connect();
  const db = cliente.db('vaultgabe_buscas');
  const pg = await abrirOrigem();
  await migrar(db, pg);

  const resultados = [];
  for (const busca of BUSCAS) {
    const sql = (await pg.query(busca.sql)).rows;
    const mongo = limpar(await executarMongo(db, busca.mongo));
    resultados.push({ ...busca, resultadoSql: sql, resultadoMongo: mongo, iguais: iguais(sql, mongo) });
  }

  await cliente.close();
  await pg.close();
  await servidor.stop();
  return resultados;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const resultados = await rodarBuscas();
  resultados.forEach((r, i) => {
    console.log(`\n${i + 1}. ${r.titulo} (${r.padrao}) -> ${r.iguais ? 'resultados iguais' : 'RESULTADOS DIFERENTES'}`);
    console.table(r.resultadoMongo);
    if (!r.iguais) { console.log('PostgreSQL:'); console.table(r.resultadoSql); }
  });
  const diferentes = resultados.filter((r) => !r.iguais).length;
  console.log(diferentes ? `\n${diferentes} busca(s) com resultado diferente.` : '\nAs 8 buscas dão o mesmo resultado nos dois bancos.');
  process.exitCode = diferentes ? 1 : 0;
}
