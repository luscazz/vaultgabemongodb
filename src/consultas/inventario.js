// Consultas da pagina inventario e da janela Novo anuncio (antes em
// inventario.sql).
import { ErroApi } from '../erros.js';
import { decimal, exprArredondar, exprDia, proximo } from './apoio.js';
import { mediaVendasComparaveis, ofertasAtivas } from './visoes.js';

const ABERTOS = ['pendente', 'ativo'];

// Campo que pode faltar no documento: vira null (como o LEFT JOIN do T1).
const ou = (campo) => ({ $ifNull: [campo, null] });

// Nome do modelo de um item (para os $lookup de armas e aberturas).
const nomeDoModelo = [
  { $lookup: { from: 'catalogo', localField: 'modelo_id', foreignField: '_id', as: 'm' } },
  { $project: { _id: 0, nome: { $first: '$m.nome_item' } } },
];

// Anuncio aberto ('pendente' ou 'ativo') do item, se houver (no maximo um).
const anuncioAberto = [
  {
    $lookup: {
      from: 'anuncios', localField: '_id', foreignField: 'item_id', as: 'a',
      pipeline: [{ $match: { status_anuncio: { $in: ABERTOS } } }],
    },
  },
  { $set: { a: { $ifNull: [{ $first: '$a' }, null] } } },
];

// Item que pode ser anunciado agora.
const podeAnunciar = {
  $and: [{ $eq: ['$a', null] }, { $eq: ['$status_item', 'disponivel'] }, '$tradable_flag'],
};

export default {
  // Linha de resumo do topo e numero de itens de cada aba.
  resumo_inventario: async (db, [usuario]) => {
    const [r] = await db.collection('itens').aggregate([
      { $match: { proprietario_id: usuario } },
      ...anuncioAberto,
      {
        $project: {
          tipo: 1,
          negociavel: { $and: [{ $eq: ['$status_item', 'disponivel'] }, '$tradable_flag'] },
          anunciado: { $ne: ['$a', null] },
        },
      },
      { $set: { pronto: { $and: ['$negociavel', { $not: '$anunciado' }] } } },
      {
        $group: {
          _id: null,
          itens: { $sum: 1 },
          negociaveis: { $sum: { $cond: ['$negociavel', 1, 0] } },
          anunciados: { $sum: { $cond: ['$anunciado', 1, 0] } },
          prontos_para_anunciar: { $sum: { $cond: ['$pronto', 1, 0] } },
          itens_equipamento: { $sum: { $cond: [{ $eq: ['$tipo', 'equipamento'] }, 1, 0] } },
          prontos_equipamento: { $sum: { $cond: [{ $and: [{ $eq: ['$tipo', 'equipamento'] }, '$pronto'] }, 1, 0] } },
          itens_cosmetico: { $sum: { $cond: [{ $eq: ['$tipo', 'cosmetico'] }, 1, 0] } },
          prontos_cosmetico: { $sum: { $cond: [{ $and: [{ $eq: ['$tipo', 'cosmetico'] }, '$pronto'] }, 1, 0] } },
          itens_consumivel: { $sum: { $cond: [{ $eq: ['$tipo', 'consumivel'] }, 1, 0] } },
          prontos_consumivel: { $sum: { $cond: [{ $and: [{ $eq: ['$tipo', 'consumivel'] }, '$pronto'] }, 1, 0] } },
        },
      },
      { $unset: '_id' },
    ]).toArray();
    // Sem itens o COUNT do T1 ainda devolve uma linha com zeros.
    return [r ?? {
      itens: 0, negociaveis: 0, anunciados: 0, prontos_para_anunciar: 0,
      itens_equipamento: 0, prontos_equipamento: 0, itens_cosmetico: 0, prontos_cosmetico: 0,
      itens_consumivel: 0, prontos_consumivel: 0,
    }];
  },

  // Itens do usuario, com os dados de cada subtipo e a situacao calculada.
  // Parametros: usuario, tipo (null = todos), so_negociaveis (true liga).
  inventario_usuario: (db, [usuario, tipo, soNegociaveis]) =>
    db.collection('itens').aggregate([
      { $match: { proprietario_id: usuario, ...(tipo ? { tipo } : {}) } },
      ...anuncioAberto,
      ...(soNegociaveis === true ? [{ $match: { $expr: podeAnunciar } }] : []),
      { $lookup: { from: 'catalogo', localField: 'modelo_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      // se este item e um cosmetico aplicado: em qual arma
      {
        $lookup: {
          from: 'itens', localField: '_id', foreignField: 'equipamento.cosmeticos_aplicados.cosmetico_id',
          as: 'arma', pipeline: nomeDoModelo,
        },
      },
      // se este item e uma arma: quais cosmeticos estao aplicados nela
      {
        $lookup: {
          from: 'itens', localField: 'equipamento.cosmeticos_aplicados.cosmetico_id', foreignField: '_id',
          as: 'cos', pipeline: nomeDoModelo,
        },
      },
      // se este item foi aberto, usado como chave ou obtido numa abertura
      {
        $lookup: {
          from: 'aberturas', localField: '_id', foreignField: 'recipiente_id', as: 'ab_rec',
          pipeline: [
            { $lookup: { from: 'itens', localField: 'item_resultado_id', foreignField: '_id', as: 'res', pipeline: nomeDoModelo } },
            { $project: { data_abertura: 1, nome: { $first: '$res.nome' } } },
          ],
        },
      },
      { $lookup: { from: 'aberturas', localField: '_id', foreignField: 'chave_id', as: 'ab_chave' } },
      {
        $lookup: {
          from: 'aberturas', localField: '_id', foreignField: 'item_resultado_id', as: 'ab_res',
          pipeline: [
            { $lookup: { from: 'itens', localField: 'recipiente_id', foreignField: '_id', as: 'rec', pipeline: nomeDoModelo } },
            { $project: { nome: { $first: '$rec.nome' } } },
          ],
        },
      },
      {
        $project: {
          _id: 0,
          item_id: '$_id',
          numero_inspecao: 1,
          data_obtencao: exprDia('$data_obtencao'),
          tipo: 1,
          modelo_id: '$m._id',
          nome: '$m.nome_item',
          imagem: ou('$m.imagem_base'),
          categoria: '$m.categoria.nome',
          raridade: '$m.raridade.nome',
          cor_raridade: '$m.raridade.cor',
          // equipamento
          float_value: ou('$equipamento.float_value'),
          desgaste: ou('$equipamento.desgaste'),
          paint_seed: ou('$equipamento.paint_seed'),
          stattrak: ou('$equipamento.stattrak_flag'),
          souvenir: ou('$equipamento.souvenir_flag'),
          // nomes separados por virgula, em ordem alfabetica (null se nenhum)
          cosmeticos_aplicados: {
            $reduce: {
              input: { $sortArray: { input: '$cos.nome', sortBy: 1 } },
              initialValue: null,
              in: { $cond: [{ $eq: ['$$value', null] }, '$$this', { $concat: ['$$value', ', ', '$$this'] }] },
            },
          },
          // cosmetico
          tipo_cosmetico: ou('$cosmetico.tipo_cosmetico'),
          aplicado_em: ou({ $first: '$arma.nome' }),
          // consumivel
          tipo_consumivel: ou('$consumivel.tipo_consumivel'),
          lacrado: ou('$consumivel.lacrado'),
          cargas_restantes: ou('$consumivel.cargas_restantes'),
          // aberturas de caixas e capsulas
          aberto_em: ou({ $first: '$ab_rec.data_abertura' }),
          resultado_abertura: ou({ $first: '$ab_rec.nome' }),
          chave_usada_em: ou({ $first: '$ab_chave.data_abertura' }),
          obtido_ao_abrir: ou({ $first: '$ab_res.nome' }),
          // negociacao
          status_item: 1,
          negociavel: '$tradable_flag',
          anuncio_id: ou('$a._id'),
          preco_anunciado: ou('$a.preco'),
          situacao: {
            $switch: {
              branches: [
                { case: { $ne: ['$a', null] }, then: 'anunciado' },
                { case: { $gt: [{ $size: '$arma' }, 0] }, then: 'aplicado' },
                { case: { $eq: ['$status_item', 'consumido'] }, then: 'consumido' },
                { case: { $or: [{ $eq: ['$status_item', 'bloqueado'] }, { $not: '$tradable_flag' }] }, then: 'bloqueado' },
              ],
              default: 'disponivel',
            },
          },
          pode_anunciar: podeAnunciar,
          // ordem: tipo, nome sem acento, nome e numero de inspecao
          ordem_tipo: { $indexOfArray: [['equipamento', 'cosmetico', 'consumivel'], '$tipo'] },
          ordem_nome: '$m.nome_busca',
        },
      },
      { $sort: { ordem_tipo: 1, ordem_nome: 1, nome: 1, numero_inspecao: 1 } },
      { $unset: ['ordem_tipo', 'ordem_nome'] },
    ]).toArray(),

  // Janela Novo anuncio, quadro "Analise de preco": ofertas que podem ser
  // compradas agora (sem as reservadas) e media das vendas comparaveis.
  // Parametros: item, preco digitado (null = ainda nao digitado).
  analise_preco_anuncio: async (db, [itemId, preco]) => {
    const item = await db.collection('itens').findOne({ _id: itemId });
    if (!item) return [];
    const [ofe] = await db.collection('anuncios').aggregate([
      ...ofertasAtivas(),
      { $match: { modelo_id: item.modelo_id, item_id: { $ne: item._id }, reservada: false } },
      { $group: { _id: null, menor: { $min: '$preco' }, ofertas: { $sum: 1 } } },
    ]).toArray();
    const ven = await mediaVendasComparaveis(db, item._id);

    // As contas com decimal exato ficam no banco, como no T1.
    const media = { $literal: decimal(ven.preco_medio) };
    const precoDigitado = { $literal: decimal(preco) };
    const [linha] = await db.collection('catalogo').aggregate([
      { $match: { _id: item.modelo_id } },
      {
        $project: {
          _id: 0,
          nome: '$nome_item',
          menor_preco_atual: { $literal: ofe?.menor ?? null },
          ofertas_atuais: { $literal: ofe?.ofertas ?? 0 },
          preco_medio_vendas: exprArredondar(media, 2),
          preco_medio_exato: media,
          vendas: { $literal: ven.vendas },
          base_media: { $literal: ven.base },
          diferenca_media_pct: exprArredondar({ $multiply: [{ $divide: [{ $subtract: [precoDigitado, media] }, media] }, 100] }, 1),
        },
      },
    ]).toArray();
    return linha ? [linha] : [];
  },

  // Janela Novo anuncio, botao "Publicar". O anuncio nasce 'ativo'.
  // Parametros: item, usuario (criador), preco, dias de validade.
  // Regras do trigger 5 do T1: so o dono anuncia, e so item disponivel e
  // negociavel. "Um anuncio aberto por item" fica no indice unico
  // anuncio_aberto_por_item (erro 11000 -> 409), que tambem barra dois
  // pedidos ao mesmo tempo.
  publicar_anuncio: async (db, [itemId, usuario, preco, dias], { cliente }) => {
    // Como o SERIAL do T1: o id e gasto mesmo se o anuncio for recusado.
    const id = await proximo(db, 'anuncio');
    const agora = new Date();
    const expira = new Date(agora.getTime() + dias * 24 * 3600_000);

    const session = cliente.startSession();
    try {
      await session.withTransaction(async () => {
        const item = await db.collection('itens').findOne({ _id: itemId }, { session });
        if (item && item.proprietario_id !== usuario) throw new ErroApi(422, 'Você não é dono deste item.');
        if (item && (item.status_item !== 'disponivel' || !item.tradable_flag)) {
          throw new ErroApi(422, 'Este item não está disponível para negociação.');
        }
        // CHECKs da tabela anuncio no T1
        if (!(dias > 0)) throw new ErroApi(400, 'A validade do anúncio precisa ser depois da publicação.');
        if (!(preco > 0)) throw new ErroApi(400, 'O preço precisa ser maior que zero.');
        await db.collection('anuncios').insertOne({
          _id: id, item_id: itemId, criador_id: usuario, data_publicacao: agora,
          preco: decimal(Number(preco).toFixed(2)), data_expiracao: expira, status_anuncio: 'ativo',
        }, { session });
        // Item ou usuario inexistente: a chave estrangeira do T1 recusava.
        const usuarioExiste = await db.collection('usuarios').countDocuments({ _id: usuario }, { session });
        if (!item || !usuarioExiste) throw new ErroApi(400, 'Os dados enviados são inválidos.');
      });
    } finally {
      await session.endSession();
    }
    return [{ anuncio_id: id, data_publicacao: agora, data_expiracao: expira }];
  },
};
