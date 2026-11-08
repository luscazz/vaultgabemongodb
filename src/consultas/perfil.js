// Consultas da pagina perfil (antes em database/consultas/perfil.sql).
// O e-mail do usuario nao e exibido: o perfil e publico.
import { textoDia } from './apoio.js';
import { ofertasAtivas, reputacoes, vendasConcluidas } from './visoes.js';

// Junta os nomes de um lado da troca em ordem alfabetica ('A, B'); null
// quando o lado nao tem itens (como o string_agg ... FILTER do T1).
const exprNomesDoLado = (lado) => ({
  $let: {
    vars: {
      nomes: {
        $sortArray: {
          input: { $map: { input: { $filter: { input: '$itens', cond: { $eq: ['$$this.lado', lado] } } }, in: '$$this.nome' } },
          sortBy: 1,
        },
      },
    },
    in: {
      $cond: [
        { $eq: [{ $size: '$$nomes' }, 0] }, null,
        { $reduce: { input: '$$nomes', initialValue: null, in: { $cond: [{ $eq: ['$$value', null] }, '$$this', { $concat: ['$$value', ', ', '$$this'] }] } } },
      ],
    },
  },
});

export default {
  // Cabecalho do perfil: dados publicos, reputacao e numeros.
  perfil_usuario: async (db, [usuario]) => {
    const u = await db.collection('usuarios').findOne({ _id: usuario });
    if (!u) return [];
    const rep = (await reputacoes(db, [usuario])).get(usuario);
    const contar = async (colecao, pipeline) =>
      (await db.collection(colecao).aggregate([...pipeline, { $count: 'n' }]).toArray())[0]?.n ?? 0;

    return [{
      id: u._id,
      apelido: u.apelido,
      nome: u.nome,
      data_cadastro: textoDia(u.data_cadastro),
      steam_guard_ativo: u.steam_guard_ativo,
      nota_media: rep ? rep.nota_media : null,
      avaliacoes: rep ? rep.avaliacoes : 0,
      vendas: await contar('vendas', [...vendasConcluidas(), { $match: { vendedor_id: usuario } }]),
      compras: await contar('vendas', vendasConcluidas({ comprador_id: usuario })),
      trocas: await db.collection('trocas').countDocuments({
        status_troca: 'concluida', $or: [{ proponente_id: usuario }, { destinatario_id: usuario }],
      }),
      anuncios_ativos: await contar('anuncios', ofertasAtivas({ criador_id: usuario })),
      itens: await db.collection('itens').countDocuments({ proprietario_id: usuario }),
    }];
  },

  // Secao "Anuncios ativos" do perfil, do mais novo para o mais antigo.
  anuncios_ativos_do_usuario: (db, [usuario]) =>
    db.collection('anuncios').aggregate([
      ...ofertasAtivas({ criador_id: usuario }),
      { $sort: { data_publicacao: -1 } },
      { $lookup: { from: 'catalogo', localField: 'modelo_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'i' } },
      { $unwind: '$i' },
      {
        $project: {
          _id: 0,
          anuncio_id: 1,
          modelo_id: 1,
          nome: '$m.nome_item',
          imagem: '$m.imagem_base',
          cor_raridade: '$m.raridade.cor',
          // so equipamento tem float e desgaste; os outros itens ficam com null
          float_value: { $ifNull: ['$i.equipamento.float_value', null] },
          desgaste: { $ifNull: ['$i.equipamento.desgaste', null] },
          preco: 1,
          data_expiracao: 1,
          reservada: 1,
        },
      },
    ]).toArray(),

  // Secao "Avaliacoes recebidas": autor, nota, comentario e a operacao avaliada.
  avaliacoes_recebidas: (db, [usuario]) =>
    db.collection('avaliacoes').aggregate([
      { $match: { avaliado_id: usuario } },
      { $sort: { data_avaliacao: -1 } },
      { $lookup: { from: 'usuarios', localField: 'autor_id', foreignField: '_id', as: 'autor' } },
      { $unwind: '$autor' },
      { $lookup: { from: 'vendas', localField: 'venda_id', foreignField: '_id', as: 'v' } },
      { $lookup: { from: 'trocas', localField: 'troca_id', foreignField: '_id', as: 't' } },
      {
        $project: {
          _id: 0,
          ticket: '$ticket_avaliacao',
          data_avaliacao: 1,
          nota: 1,
          comentario: { $ifNull: ['$comentario', null] },
          autor_id: '$autor._id',
          autor: '$autor.apelido',
          origem: { $cond: [{ $ne: [{ $ifNull: ['$venda_id', null] }, null] }, 'venda', 'troca'] },
          protocolo: {
            $ifNull: [{ $first: '$v.protocolo_venda' }, { $first: '$t.protocolo_troca' }, null],
          },
        },
      },
    ]).toArray(),

  // Secao "Historico de trocas": o papel do usuario, a outra parte e os
  // itens de cada lado. Trocas sem itens ficam de fora (JOIN do T1).
  trocas_do_usuario: (db, [usuario]) =>
    db.collection('trocas').aggregate([
      { $match: { $or: [{ proponente_id: usuario }, { destinatario_id: usuario }] } },
      {
        $addFields: {
          papel: { $cond: [{ $eq: ['$proponente_id', usuario] }, 'proponente', 'destinatario'] },
          outro_id: { $cond: [{ $eq: ['$proponente_id', usuario] }, '$destinatario_id', '$proponente_id'] },
        },
      },
      { $lookup: { from: 'usuarios', localField: 'outro_id', foreignField: '_id', as: 'outro' } },
      { $unwind: '$outro' },
      // nome do modelo de cada item da troca
      { $unwind: '$itens' },
      { $lookup: { from: 'itens', localField: 'itens.item_id', foreignField: '_id', as: 'i' } },
      { $unwind: '$i' },
      { $lookup: { from: 'catalogo', localField: 'i.modelo_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' },
      {
        $group: {
          _id: '$_id',
          protocolo: { $first: '$protocolo_troca' },
          status: { $first: '$status_troca' },
          data_proposta: { $first: '$data_proposta' },
          data_efetivacao: { $first: '$data_efetivacao' },
          papel: { $first: '$papel' },
          outro_usuario_id: { $first: '$outro._id' },
          outro_usuario: { $first: '$outro.apelido' },
          itens: { $push: { nome: '$m.nome_item', lado: '$itens.lado_troca' } },
        },
      },
      { $sort: { data_proposta: -1 } },
      {
        $project: {
          _id: 0,
          protocolo: 1,
          status: 1,
          data_proposta: 1,
          data_efetivacao: { $ifNull: ['$data_efetivacao', null] },
          papel: 1,
          outro_usuario_id: 1,
          outro_usuario: 1,
          itens_oferecidos: exprNomesDoLado('oferecido'),
          itens_solicitados: exprNomesDoLado('solicitado'),
        },
      },
    ]).toArray(),
};
