// Conferencia da migracao: compara o PostgreSQL de origem (scripts 01 a 04)
// com o MongoDB e confere regras do T1 nos documentos.
//   1. Quantidade de linhas de cada tabela x documentos (ou subdocumentos).
//   2. Totais em dinheiro iguais nos dois bancos.
//   3. Regras do T1 que continuam valendo nos documentos.
//
// Uso: npm run conferir   (logo depois de npm run banco; as compras e os
// anuncios feitos no site mudam as quantidades)
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { abrirOrigem } from './migrar.mjs';

const tamanho = (campo) => [{ $group: { _id: null, n: { $sum: { $size: { $ifNull: [campo, []] } } } } }];

// Tabela do T1 -> como contar o mesmo dado no MongoDB.
const CONTAGENS = [
  ['categoria_item', 'categorias', {}],
  ['raridade', 'raridades', {}],
  ['colecao', 'colecoes', {}],
  ['usuario', 'usuarios', {}],
  ['item_catalogo', 'catalogo', {}],
  ['item_instancia', 'itens', {}],
  ['equipamento', 'itens', { tipo: 'equipamento', equipamento: { $type: 'object' } }],
  ['cosmetico', 'itens', { tipo: 'cosmetico', cosmetico: { $type: 'object' } }],
  ['consumivel', 'itens', { tipo: 'consumivel', consumivel: { $type: 'object' } }],
  ['aplicacao_cosmetico', 'itens', tamanho('$equipamento.cosmeticos_aplicados')],
  ['anuncio', 'anuncios', {}],
  ['venda', 'vendas', {}],
  ['pagamento', 'vendas', { pagamento: { $type: 'object' } }],
  ['nota_fiscal', 'vendas', { nota_fiscal: { $type: 'object' } }],
  ['troca', 'trocas', {}],
  ['troca_item', 'trocas', tamanho('$itens')],
  ['avaliacao', 'avaliacoes', {}],
  ['avaliacao_venda', 'avaliacoes', { venda_id: { $exists: true } }],
  ['avaliacao_troca', 'avaliacoes', { troca_id: { $exists: true } }],
  ['abertura_recipiente', 'aberturas', {}],
];

async function contar(db, colecao, regra) {
  if (Array.isArray(regra)) return (await db.collection(colecao).aggregate(regra).toArray())[0]?.n ?? 0;
  return db.collection(colecao).countDocuments(regra);
}

// Regras do T1: cada consulta devolve os documentos que violam a regra.
const REGRAS = [
  ['Todo item está em exatamente um subtipo', 'itens', [
    { $match: { $expr: { $ne: [{ $size: { $filter: { input: [{ $type: '$equipamento' }, { $type: '$cosmetico' }, { $type: '$consumivel' }], cond: { $eq: ['$$this', 'object'] } } } }, 1] } } }]],
  ['Equipamento com no máximo 6 cosméticos', 'itens', [
    { $match: { $expr: { $gt: [{ $size: { $ifNull: ['$equipamento.cosmeticos_aplicados', []] } }, 6] } } }]],
  ['Cosmético aplicado é do mesmo dono da arma, consumido e não negociável', 'itens', [
    { $unwind: '$equipamento.cosmeticos_aplicados' },
    { $lookup: { from: 'itens', localField: 'equipamento.cosmeticos_aplicados.cosmetico_id', foreignField: '_id', as: 'c' } },
    { $unwind: '$c' },
    { $match: { $or: [{ $expr: { $ne: ['$c.proprietario_id', '$proprietario_id'] } }, { 'c.status_item': { $ne: 'consumido' } }, { 'c.tradable_flag': true }] } }]],
  ['Float do equipamento dentro da faixa do modelo', 'itens', [
    { $match: { tipo: 'equipamento' } },
    { $lookup: { from: 'catalogo', localField: 'modelo_id', foreignField: '_id', as: 'm' } },
    { $unwind: '$m' },
    { $match: { $expr: { $or: [{ $lt: ['$equipamento.float_value', '$m.float_min'] }, { $gt: ['$equipamento.float_value', '$m.float_max'] }] } } }]],
  ['Pagamento e nota fiscal com o mesmo valor da venda', 'vendas', [
    { $match: { $expr: { $or: [{ $ne: ['$pagamento.valor', '$valor_venda'] }, { $and: [{ $ne: ['$nota_fiscal', null] }, { $ne: ['$nota_fiscal.valor_total', '$valor_venda'] }] }] } } }]],
  ['Comprador nunca é o criador do anúncio', 'vendas', [
    { $lookup: { from: 'anuncios', localField: 'anuncio_id', foreignField: '_id', as: 'a' } },
    { $unwind: '$a' },
    { $match: { $expr: { $eq: ['$comprador_id', '$a.criador_id'] } } }]],
  ['Anúncio vendido tem venda concluída (e vice-versa)', 'anuncios', [
    { $lookup: { from: 'vendas', localField: '_id', foreignField: 'anuncio_id', pipeline: [{ $match: { status_venda: 'concluida' } }], as: 'v' } },
    { $match: { $expr: { $ne: [{ $eq: ['$status_anuncio', 'vendido'] }, { $gt: [{ $size: '$v' }, 0] }] } } }]],
  ['Anúncio aberto: item do criador, disponível e negociável', 'anuncios', [
    { $match: { status_anuncio: { $in: ['pendente', 'ativo'] } } },
    { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'i' } },
    { $unwind: '$i' },
    { $match: { $or: [{ $expr: { $ne: ['$i.proprietario_id', '$criador_id'] } }, { 'i.status_item': { $ne: 'disponivel' } }, { 'i.tradable_flag': false }] } }]],
  ['No máximo um anúncio aberto por item', 'anuncios', [
    { $match: { status_anuncio: { $in: ['pendente', 'ativo'] } } },
    { $group: { _id: '$item_id', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]],
  ['Toda troca tem item oferecido e item solicitado', 'trocas', [
    { $match: { $or: [{ 'itens.lado_troca': { $ne: 'oferecido' } }, { 'itens.lado_troca': { $ne: 'solicitado' } }] } }]],
  ['Avaliação é de uma venda ou de uma troca (nunca das duas)', 'avaliacoes', [
    { $match: { $expr: { $ne: [{ $add: [{ $cond: [{ $ifNull: ['$venda_id', false] }, 1, 0] }, { $cond: [{ $ifNull: ['$troca_id', false] }, 1, 0] }] }, 1] } } }]],
  ['Avaliação de venda feita pelo comprador ou pelo vendedor, sobre a outra parte', 'avaliacoes', [
    { $match: { venda_id: { $exists: true } } },
    { $lookup: { from: 'vendas', localField: 'venda_id', foreignField: '_id', as: 'v' } }, { $unwind: '$v' },
    { $lookup: { from: 'anuncios', localField: 'v.anuncio_id', foreignField: '_id', as: 'a' } }, { $unwind: '$a' },
    { $match: { $expr: { $not: { $or: [
      { $and: [{ $eq: ['$autor_id', '$v.comprador_id'] }, { $eq: ['$avaliado_id', '$a.criador_id'] }] },
      { $and: [{ $eq: ['$autor_id', '$a.criador_id'] }, { $eq: ['$avaliado_id', '$v.comprador_id'] }] },
    ] } } } }]],
];

export async function conferir(db, pg) {
  const linhas = [];
  let erros = 0;

  linhas.push('1. Quantidades (PostgreSQL x MongoDB)');
  for (const [tabela, colecao, regra] of CONTAGENS) {
    const nPg = Number((await pg.query(`SELECT count(*) AS n FROM ${tabela}`)).rows[0].n);
    const nMongo = await contar(db, colecao, regra);
    if (nPg !== nMongo) erros++;
    linhas.push(`   ${nPg === nMongo ? 'OK ' : 'ERRO'} ${tabela.padEnd(20)} ${String(nPg).padStart(4)} -> ${String(nMongo).padStart(4)}  ${colecao}`);
  }

  linhas.push('2. Totais em dinheiro');
  const totalPg = (await pg.query(`SELECT COALESCE(SUM(valor_venda), 0)::TEXT AS t FROM venda WHERE status_venda = 'concluida'`)).rows[0].t;
  const [m] = await db.collection('vendas').aggregate([{ $match: { status_venda: 'concluida' } }, { $group: { _id: null, t: { $sum: '$valor_venda' } } }]).toArray();
  const totalMongo = m?.t?.toString() ?? '0';
  if (Number(totalPg) !== Number(totalMongo)) erros++;
  linhas.push(`   ${Number(totalPg) === Number(totalMongo) ? 'OK ' : 'ERRO'} vendas concluídas: R$ ${totalPg} -> R$ ${totalMongo}`);

  linhas.push('3. Regras do T1 nos documentos');
  for (const [descricao, colecao, pipeline] of REGRAS) {
    const n = (await db.collection(colecao).aggregate(pipeline).toArray()).length;
    if (n) erros++;
    linhas.push(`   ${n ? 'ERRO' : 'OK '} ${descricao}${n ? ` (${n} violação(ões))` : ''}`);
  }

  return { linhas, erros };
}

// Execucao direta (npm run conferir).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Defina MONGODB_URI no .env.');
    process.exit(1);
  }
  const cliente = new MongoClient(uri);
  await cliente.connect();
  const pg = await abrirOrigem();
  const { linhas, erros } = await conferir(cliente.db(process.env.MONGODB_DB || 'vaultgabe'), pg);
  console.log(linhas.join('\n'));
  console.log(erros ? `\n${erros} diferença(s) encontrada(s).` : '\nMigração conferida: tudo OK.');
  await pg.close();
  await cliente.close();
  process.exitCode = erros ? 1 : 0;
}
