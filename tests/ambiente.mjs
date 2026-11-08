// Ambiente dos testes: os dois bancos lado a lado, com os mesmos dados.
//   - PostgreSQL do T1 em memoria (PGlite), montado com origem_postgresql/
//   - MongoDB em memoria (mongodb-memory-server), preenchido pela migracao
// Nenhum banco real e usado: nao precisa de internet nem de .env.
import fs from 'node:fs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { abrirOrigem, migrar } from '../database/migrar.mjs';
import { usarBanco, consultar } from '../src/banco.js';
import { tratarErros as errosMongo } from '../src/erros.js';
import { tratarErros as errosPostgres } from './erros_postgresql.mjs';

// Resposta de erro que a API daria ({ status, erro }).
function respostaDeErro(tratar, err) {
  const res = { headersSent: false };
  res.status = (s) => { res.codigo = s; return res; };
  res.json = (c) => { res.corpo = c; return res; };
  tratar(err, {}, res, () => {});
  return { status: res.codigo, erro: res.corpo?.erro };
}

// Consultas SQL do T1 pelo nome (mesmo formato do T1).
function carregarSql() {
  const pasta = new URL('../database/origem_postgresql/consultas/', import.meta.url);
  const consultas = new Map();
  for (const arquivo of fs.readdirSync(pasta).filter((f) => f.endsWith('.sql'))) {
    for (const bloco of fs.readFileSync(new URL(arquivo, pasta), 'utf8').split(/^-- name: /m).slice(1)) {
      consultas.set(bloco.slice(0, bloco.indexOf('\n')).trim(), bloco.slice(bloco.indexOf('\n') + 1));
    }
  }
  return consultas;
}

export async function abrirAmbiente() {
  const servidor = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const cliente = new MongoClient(servidor.getUri());
  await cliente.connect();
  const db = cliente.db('vaultgabe_teste');

  const pg = await abrirOrigem();
  await migrar(db, pg);
  usarBanco(cliente, db);
  const sql = carregarSql();

  return {
    db, pg, cliente, uri: servidor.getUri(),
    // Mesma consulta nos dois bancos: { linhas } ou { erro: { status, erro } }.
    noPostgres: async (nome, params = []) => {
      try { return { linhas: (await pg.query(sql.get(nome), params)).rows }; }
      catch (err) { return { erro: respostaDeErro(errosPostgres, err) }; }
    },
    noMongo: async (nome, params = []) => {
      try { return { linhas: await consultar(nome, params) }; }
      catch (err) { return { erro: respostaDeErro(errosMongo, err) }; }
    },
    // Primeiro valor de uma consulta SQL (para achar ids nos casos de teste).
    id: async (texto, params = []) => Object.values((await pg.query(texto, params)).rows[0] ?? {})[0],
    nomesSql: [...sql.keys()],
    fechar: async () => { await cliente.close(); await pg.close(); await servidor.stop(); },
  };
}
