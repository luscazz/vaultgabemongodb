// Teste da migracao: migra os dados do T1 para um MongoDB em memoria e roda
// a mesma conferencia de "npm run conferir".
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { abrirOrigem, migrar } from '../database/migrar.mjs';
import { conferir } from '../database/conferir.mjs';

const servidor = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const cliente = new MongoClient(servidor.getUri());
await cliente.connect();
const db = cliente.db('vaultgabe_teste');
const pg = await abrirOrigem();

await migrar(db, pg);
const { linhas, erros } = await conferir(db, pg);
console.log(linhas.join('\n'));

// A validacao das colecoes recusa documentos fora das regras.
let recusados = 0;
const tentar = async (colecao, doc) => { try { await db.collection(colecao).insertOne(doc); } catch (e) { if (e.code === 121) recusados++; } };
await tentar('avaliacoes', { _id: 9001, ticket_avaliacao: 'X', autor_id: 1, avaliado_id: 2, data_avaliacao: new Date(), nota: 6 });
await tentar('anuncios', { _id: 9001, item_id: 1, criador_id: 1, data_publicacao: new Date(), preco: 10, data_expiracao: new Date(), status_anuncio: 'ativo' });
await tentar('itens', { _id: 9001, numero_inspecao: 'X', modelo_id: 1, proprietario_id: 1, tradable_flag: true, status_item: 'perdido', tipo: 'equipamento' });
const { Decimal128 } = await import('mongodb');
const agora = new Date(), depois = new Date(Date.now() + 86_400_000);
await tentar('anuncios', { _id: 9002, item_id: 1, criador_id: 1, data_publicacao: agora, preco: Decimal128.fromString('-5.00'), data_expiracao: depois, status_anuncio: 'ativo' });
await tentar('anuncios', { _id: 9003, item_id: 1, criador_id: 1, data_publicacao: depois, preco: Decimal128.fromString('5.00'), data_expiracao: agora, status_anuncio: 'ativo' });
await tentar('itens', { _id: 9004, numero_inspecao: 'Y', modelo_id: 1, proprietario_id: 1, tradable_flag: true, status_item: 'disponivel', tipo: 'equipamento', cosmetico: { tipo_cosmetico: 'adesivo' } });
await tentar('avaliacoes', { _id: 9005, ticket_avaliacao: 'Z', autor_id: 1, avaliado_id: 1, data_avaliacao: agora, nota: 5 });
console.log(`   ${recusados === 7 ? 'OK ' : 'ERRO'} validacao recusa nota 6, preco sem decimal, status invalido, preco negativo, validade antes da publicacao, tipo diferente do subtipo e autoavaliacao (${recusados} de 7)`);

await cliente.close();
await pg.close();
await servidor.stop();
const falhas = erros + (recusados === 7 ? 0 : 1);
console.log(falhas ? `\n${falhas} problema(s) na migracao.` : '\nMigracao: tudo OK.');
process.exitCode = falhas ? 1 : 0;
