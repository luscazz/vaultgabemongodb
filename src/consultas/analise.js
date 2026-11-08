// Consultas da pagina analise (antes em database/consultas/analise.sql).
// Filtros comuns: [inicio, fim, categoria], todos opcionais (null = sem filtro).
import { FUSO, deSaoPaulo, exprArredondar, textoDia, decimal } from './apoio.js';
import { vendasConcluidas, ofertasAtivas } from './visoes.js';

// Dia seguinte de 'AAAA-MM-DD' (o fim do periodo e inclusive).
const diaSeguinte = (dia) => new Date(Date.parse(`${dia}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

// Vendas concluidas do periodo e da categoria (inicio e fim sao dias de Sao Paulo).
function vendasFiltradas([inicio, fim, categoria]) {
  const data = {};
  if (inicio) data.$gte = deSaoPaulo(inicio);
  if (fim) data.$lt = deSaoPaulo(diaSeguinte(fim));
  const etapas = vendasConcluidas(Object.keys(data).length ? { data_venda: data } : {});
  if (categoria !== null && categoria !== undefined) etapas.push({ $match: { categoria_id: categoria } });
  return etapas;
}

// Contagem, volume e preco medio (2 casas) de um grupo de vendas.
const totais = {
  vendas: { $sum: 1 },
  volume: { $sum: { $toDecimal: '$valor' } },
  media: { $avg: { $toDecimal: '$valor' } },
};

// LIMIT COALESCE($n, 10); o $limit do MongoDB nao aceita 0.
const limitar = (limite) => {
  const n = limite ?? 10;
  return n > 0 ? [{ $limit: n }] : [{ $match: { _id: { $exists: false } } }];
};

export default {
  // Cartoes do topo. Sempre uma linha, mesmo sem vendas.
  indicadores_gerais: async (db, params) => {
    const categoria = params[2];
    const [t] = await db.collection('vendas').aggregate([
      ...vendasFiltradas(params),
      {
        $group: {
          _id: null, vendas: { $sum: 1 }, volume: { $sum: { $toDecimal: '$valor' } }, media: { $avg: { $toDecimal: '$valor' } },
          compradores: { $addToSet: '$comprador_id' }, vendedores: { $addToSet: '$vendedor_id' },
        },
      },
      {
        $project: {
          _id: 0, vendas: 1, volume: 1, ticket_medio: exprArredondar('$media', 2),
          compradores: { $size: '$compradores' }, vendedores: { $size: '$vendedores' },
        },
      },
    ]).toArray();

    // Ofertas a venda agora (sem as reservadas), so com o filtro de categoria
    const ofertas = await db.collection('anuncios').aggregate([
      ...ofertasAtivas(),
      { $match: { reservada: false } },
      { $lookup: { from: 'catalogo', localField: 'modelo_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      ...(categoria !== null && categoria !== undefined ? [{ $match: { 'm.categoria.id': categoria } }] : []),
      { $count: 'n' },
    ]).toArray();

    // Venda concluida mais recente de todo o historico, sem filtros
    const ultima = await db.collection('vendas')
      .find({ status_venda: 'concluida' }, { projection: { data_venda: 1 } })
      .sort({ data_venda: -1 }).limit(1).toArray();

    // Sem vendas no filtro: COUNT 0, SUM com COALESCE 0 e AVG nulo
    const r = t ?? { vendas: 0, volume: decimal('0'), ticket_medio: null, compradores: 0, vendedores: 0 };
    return [{
      ...r,
      ofertas_ativas: ofertas.length ? ofertas[0].n : 0,
      ultima_venda: ultima.length ? textoDia(ultima[0].data_venda) : null,
    }];
  },

  // Grafico de vendas e volume por mes (mes = primeiro dia, em Sao Paulo).
  vendas_por_mes: (db, params) =>
    db.collection('vendas').aggregate([
      ...vendasFiltradas(params),
      { $group: { _id: { $concat: [{ $dateToString: { date: '$data_venda', format: '%Y-%m', timezone: FUSO } }, '-01'] }, ...totais } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, mes: '$_id', vendas: 1, volume: 1, preco_medio: exprArredondar('$media', 2) } },
    ]).toArray(),

  // Preco medio por raridade, do maior para o menor.
  preco_medio_por_raridade: (db, params) =>
    db.collection('vendas').aggregate([
      ...vendasFiltradas(params),
      { $group: { _id: '$raridade_id', ...totais } },
      { $lookup: { from: 'raridades', localField: '_id', foreignField: '_id', as: 'r' } },
      { $unwind: '$r' },
      {
        $project: {
          _id: 0, raridade: '$r.nome_raridade', cor: '$r.cor_hexadecimal',
          vendas: 1, preco_medio: exprArredondar('$media', 2), volume: 1,
        },
      },
      { $sort: { preco_medio: -1 } },
    ]).toArray(),

  // Volume negociado por categoria, do maior para o menor.
  volume_por_categoria: (db, params) =>
    db.collection('vendas').aggregate([
      ...vendasFiltradas(params),
      { $group: { _id: '$categoria_id', ...totais } },
      { $lookup: { from: 'categorias', localField: '_id', foreignField: '_id', as: 'c' } },
      { $unwind: '$c' },
      { $project: { _id: 0, categoria: '$c.nome_categoria', vendas: 1, volume: 1, preco_medio: exprArredondar('$media', 2) } },
      { $sort: { volume: -1 } },
    ]).toArray(),

  // Skins mais vendidas no periodo. params[3] = limite.
  mais_negociadas: (db, params) =>
    db.collection('vendas').aggregate([
      ...vendasFiltradas(params),
      { $group: { _id: '$modelo_id', ...totais } },
      { $lookup: { from: 'catalogo', localField: '_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      { $sort: { vendas: -1, volume: -1, 'm.nome_item': 1 } },
      ...limitar(params[3]),
      {
        $project: {
          _id: 0, modelo_id: '$_id', nome: '$m.nome_item', cor_raridade: '$m.raridade.cor',
          vendas: 1, volume: 1, preco_medio: exprArredondar('$media', 2),
        },
      },
    ]).toArray(),

  // Maiores variacoes de preco: primeira x ultima venda de cada modelo com
  // 2 ou mais vendas no periodo. params[3] = limite.
  maiores_variacoes: (db, params) =>
    db.collection('vendas').aggregate([
      ...vendasFiltradas(params),
      { $sort: { modelo_id: 1, data_venda: 1 } },
      {
        $group: {
          _id: '$modelo_id', vendas: { $sum: 1 },
          primeiro_preco: { $first: { $toDecimal: '$valor' } }, ultimo_preco: { $last: { $toDecimal: '$valor' } },
        },
      },
      { $match: { vendas: { $gte: 2 } } },
      { $lookup: { from: 'catalogo', localField: '_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      {
        $addFields: {
          diferenca: { $subtract: ['$ultimo_preco', '$primeiro_preco'] },
          ordem: { $divide: [{ $abs: { $subtract: ['$ultimo_preco', '$primeiro_preco'] } }, '$primeiro_preco'] },
        },
      },
      { $sort: { ordem: -1, 'm.nome_item': 1 } },
      ...limitar(params[3]),
      {
        $project: {
          _id: 0, modelo_id: '$_id', nome: '$m.nome_item', vendas: 1, primeiro_preco: 1, ultimo_preco: 1,
          variacao_pct: exprArredondar({ $multiply: [{ $divide: ['$diferenca', '$primeiro_preco'] }, 100] }, 1),
        },
      },
    ]).toArray(),

  // Reputacao como vendedor: so as notas que os compradores deram ao criador
  // do anuncio. Nao usa os filtros comuns. params[0] = limite.
  vendedores_mais_bem_avaliados: async (db, params) => {
    const linhas = await db.collection('avaliacoes').aggregate([
      { $match: { venda_id: { $exists: true } } },
      { $lookup: { from: 'vendas', localField: 'venda_id', foreignField: '_id', as: 'v' } },
      { $unwind: '$v' },
      { $lookup: { from: 'anuncios', localField: 'v.anuncio_id', foreignField: '_id', as: 'a' } },
      { $unwind: '$a' },
      { $match: { $expr: { $eq: ['$avaliado_id', '$a.criador_id'] } } },
      { $group: { _id: '$a.criador_id', media: { $avg: { $toDecimal: '$nota' } }, avaliacoes: { $sum: 1 } } },
      { $lookup: { from: 'usuarios', localField: '_id', foreignField: '_id', as: 'u' } },
      { $unwind: '$u' },
      // media exata, nao a arredondada
      { $sort: { media: -1, avaliacoes: -1, 'u.apelido': 1 } },
      ...limitar(params[0]),
      { $project: { _id: 0, usuario_id: '$_id', apelido: '$u.apelido', nota_media: exprArredondar('$media', 1), avaliacoes: 1 } },
    ]).toArray();

    // Vendas concluidas de cada vendedor do ranking
    const vendas = await db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $match: { vendedor_id: { $in: linhas.map((l) => l.usuario_id) } } },
      { $group: { _id: '$vendedor_id', n: { $sum: 1 } } },
    ]).toArray();
    const porVendedor = new Map(vendas.map((v) => [v._id, v.n]));
    return linhas.map((l) => ({ ...l, vendas: porVendedor.get(l.usuario_id) ?? 0 }));
  },
};
