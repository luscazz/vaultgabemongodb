// Etapas de agregacao reutilizadas por varias consultas, no lugar das
// visoes (vw_*) e da funcao fn_media_vendas_comparaveis do T1.
import { exprArredondar } from './apoio.js';

// vw_vendas_concluidas: comecando em "vendas", cada venda concluida com o
// anuncio, o item e o modelo. Campos: venda_id, protocolo, data_venda,
// valor, anuncio_id, vendedor_id, comprador_id, item_id, modelo_id,
// categoria_id, raridade_id.
export const vendasConcluidas = (filtro = {}) => [
  { $match: { status_venda: 'concluida', ...filtro } },
  { $lookup: { from: 'anuncios', localField: 'anuncio_id', foreignField: '_id', as: 'a' } },
  { $unwind: '$a' },
  { $lookup: { from: 'itens', localField: 'a.item_id', foreignField: '_id', as: 'i' } },
  { $unwind: '$i' },
  { $lookup: { from: 'catalogo', localField: 'i.modelo_id', foreignField: '_id', as: 'm' } },
  { $unwind: '$m' },
  {
    $project: {
      _id: 0, venda_id: '$_id', protocolo: '$protocolo_venda', data_venda: 1, valor: '$valor_venda',
      anuncio_id: '$a._id', vendedor_id: '$a.criador_id', comprador_id: 1, item_id: '$i._id',
      modelo_id: '$i.modelo_id', categoria_id: '$m.categoria.id', raridade_id: '$m.raridade.id',
    },
  },
];

// vw_ofertas_ativas: comecando em "anuncios", os anuncios ativos e nao
// vencidos, com o item. "reservada" marca os que tem venda pendente.
// Campos: anuncio_id, preco, data_publicacao, data_expiracao, vendedor_id,
// item_id, numero_inspecao, modelo_id, reservada.
export const ofertasAtivas = (filtro = {}) => [
  { $match: { status_anuncio: 'ativo', data_expiracao: { $gt: new Date() }, ...filtro } },
  { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'i' } },
  { $unwind: '$i' },
  {
    $lookup: {
      from: 'vendas', localField: '_id', foreignField: 'anuncio_id', as: 'pendentes',
      pipeline: [{ $match: { status_venda: 'pendente' } }, { $project: { _id: 1 } }],
    },
  },
  {
    $project: {
      _id: 0, anuncio_id: '$_id', preco: 1, data_publicacao: 1, data_expiracao: 1, vendedor_id: '$criador_id',
      item_id: '$i._id', numero_inspecao: '$i.numero_inspecao', modelo_id: '$i.modelo_id',
      reservada: { $gt: [{ $size: '$pendentes' }, 0] },
    },
  },
];

// vw_reputacao: nota media (1 casa) e numero de avaliacoes de cada usuario.
// Devolve um Map usuario_id -> { nota_media, avaliacoes }.
export async function reputacoes(db, usuarios) {
  const filtro = usuarios ? { avaliado_id: { $in: usuarios } } : {};
  const linhas = await db.collection('avaliacoes').aggregate([
    { $match: filtro },
    { $group: { _id: '$avaliado_id', media: { $avg: { $toDecimal: '$nota' } }, avaliacoes: { $sum: 1 } } },
    { $project: { nota_media: exprArredondar('$media', 1), avaliacoes: 1 } },
  ]).toArray();
  return new Map(linhas.map((l) => [l._id, { nota_media: l.nota_media, avaliacoes: l.avaliacoes }]));
}

// fn_media_vendas_comparaveis: media das vendas concluidas do mesmo modelo
// e da mesma versao do item (desgaste, StatTrak e Souvenir) quando ha 2 ou
// mais; senao (ou fora de equipamento), todas as vendas do modelo.
// Devolve { preco_medio (decimal, sem arredondar), vendas, base }.
export async function mediaVendasComparaveis(db, itemId) {
  const alvo = await db.collection('itens').findOne({ _id: itemId });
  if (!alvo) return { preco_medio: null, vendas: 0, base: 'modelo' };
  const vendidos = await db.collection('vendas').aggregate([
    ...vendasConcluidas(),
    { $match: { modelo_id: alvo.modelo_id } },
    { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'iv' } },
    { $unwind: '$iv' },
    { $project: { valor: 1, e: '$iv.equipamento' } },
  ]).toArray();

  const e = alvo.equipamento;
  const mesmaVersao = (v) => e && v.e
    && v.e.desgaste === e.desgaste && v.e.stattrak_flag === e.stattrak_flag && v.e.souvenir_flag === e.souvenir_flag;
  const versao = vendidos.filter(mesmaVersao);
  const lista = versao.length >= 2 ? versao : vendidos;
  return {
    preco_medio: lista.length ? media(lista.map((v) => v.valor)) : null,
    vendas: lista.length,
    base: versao.length >= 2 ? 'versao' : 'modelo',
  };
}

// Media exata de valores em dinheiro, igual ao AVG do PostgreSQL: soma em
// centavos inteiros (sem erro de ponto flutuante), com o mesmo numero de
// casas decimais e arredondando o meio para longe do zero.
function media(valores) {
  const centavos = valores.reduce((s, v) => s + BigInt(Math.round(Number(v.toString()) * 100)), 0n);
  const n = valores.length;
  const soma = Number(centavos) / 100;
  // casas decimais: regra do PostgreSQL para divisao de NUMERIC (base 10000)
  const peso = Math.floor(Math.log10(soma) / 4);
  const primeiro = Math.floor(soma / 10000 ** peso);
  const casas = Math.max(16 - 4 * (peso - (primeiro <= n ? 1 : 0)), 2);
  const divisor = BigInt(n) * 100n;
  const q = (centavos * 10n ** BigInt(casas) * 2n + divisor) / (2n * divisor);
  const texto = q.toString().padStart(casas + 1, '0');
  return `${texto.slice(0, -casas)}.${texto.slice(-casas)}`;
}
