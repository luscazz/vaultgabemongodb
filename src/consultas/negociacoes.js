// Consultas da pagina negociacoes (antes em database/consultas/negociacoes.sql)
// e da janela Avaliar vendedor.
import { ErroApi } from '../erros.js';
import { numeroProtocolo, proximo } from './apoio.js';
import { vendasConcluidas } from './visoes.js';

const ABERTOS = ['pendente', 'ativo'];
const ENCERRADOS = ['cancelado', 'expirado'];

// Junta o item (i) e o modelo (m) a partir do campo com o id do item.
const comItem = (campoItem) => [
  { $lookup: { from: 'itens', localField: campoItem, foreignField: '_id', as: 'i' } },
  { $unwind: '$i' },
  { $lookup: { from: 'catalogo', localField: 'i.modelo_id', foreignField: '_id', as: 'm' } },
  { $unwind: '$m' },
];

// Campos do item que todas as abas mostram.
const camposDoItem = {
  modelo_id: '$m._id',
  nome: '$m.nome_item',
  imagem: '$m.imagem_base',
  numero_inspecao: '$i.numero_inspecao',
  float_value: { $ifNull: ['$i.equipamento.float_value', null] },
  desgaste: { $ifNull: ['$i.equipamento.desgaste', null] },
};

// Anuncios do usuario com um dos status (abas A venda e Encerrados).
const anunciosDoUsuario = (db, usuario, status, etapasExtras = [], camposExtras = {}) =>
  db.collection('anuncios').aggregate([
    { $match: { criador_id: usuario, status_anuncio: { $in: status } } },
    ...comItem('item_id'),
    ...etapasExtras,
    { $sort: { data_publicacao: -1 } },
    {
      $project: {
        _id: 0, anuncio_id: '$_id', ...camposDoItem,
        preco: 1, data_publicacao: 1, data_expiracao: 1, status_anuncio: 1, ...camposExtras,
      },
    },
  ]).toArray();

// Espaco no inicio e no fim (como o btrim do PostgreSQL); vazio vira null.
const limparComentario = (texto) => {
  if (texto === null || texto === undefined) return null;
  const t = String(texto).replace(/^ +| +$/g, '');
  return t === '' ? null : t;
};

export default {
  // Numeros das abas: A venda | Vendidos | Comprados | Encerrados.
  contar_negociacoes: async (db, [usuario]) => {
    const anuncios = db.collection('anuncios');
    const [vendidos] = await db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $match: { vendedor_id: usuario } },
      { $count: 'n' },
    ]).toArray();
    return [{
      a_venda: await anuncios.countDocuments({ criador_id: usuario, status_anuncio: { $in: ABERTOS } }),
      vendidos: vendidos?.n ?? 0,
      comprados: await db.collection('vendas').countDocuments({ comprador_id: usuario }),
      encerrados: await anuncios.countDocuments({ criador_id: usuario, status_anuncio: { $in: ENCERRADOS } }),
    }];
  },

  // Aba A venda: anuncios abertos; com venda pendente nao pode cancelar.
  anuncios_a_venda: (db, [usuario]) =>
    anunciosDoUsuario(db, usuario, ABERTOS, [
      {
        $lookup: {
          from: 'vendas', localField: '_id', foreignField: 'anuncio_id', as: 'vp',
          pipeline: [{ $match: { status_venda: 'pendente' } }],
        },
      },
      { $unwind: { path: '$vp', preserveNullAndEmptyArrays: true } },
    ], {
      venda_pendente: { $ifNull: ['$vp.protocolo_venda', null] },
      pode_cancelar: { $eq: [{ $ifNull: ['$vp._id', null] }, null] },
    }),

  // Aba Vendidos: vendas concluidas em que o usuario foi o vendedor.
  anuncios_vendidos: (db, [usuario]) =>
    db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $match: { vendedor_id: usuario } },
      // pagamento e nota fiscal ficam dentro da venda
      { $lookup: { from: 'vendas', localField: 'venda_id', foreignField: '_id', as: 'v' } },
      { $unwind: '$v' },
      ...comItem('item_id'),
      { $lookup: { from: 'usuarios', localField: 'comprador_id', foreignField: '_id', as: 'comp' } },
      { $unwind: '$comp' },
      { $sort: { data_venda: -1 } },
      {
        $project: {
          _id: 0, venda_id: 1, protocolo: 1, data_venda: 1, valor: 1, ...camposDoItem,
          comprador_id: '$comp._id', comprador: '$comp.apelido',
          metodo_pagamento: '$v.pagamento.metodo_pagamento',
          chave_nota_fiscal: { $ifNull: ['$v.nota_fiscal.chave', null] },
        },
      },
    ]).toArray(),

  // Aba Comprados: todas as compras do usuario, com pagamento, nota fiscal
  // e se ele ja avaliou a venda.
  compras_do_usuario: (db, [usuario]) =>
    db.collection('vendas').aggregate([
      { $match: { comprador_id: usuario } },
      { $lookup: { from: 'anuncios', localField: 'anuncio_id', foreignField: '_id', as: 'a' } },
      { $unwind: '$a' },
      ...comItem('a.item_id'),
      { $lookup: { from: 'usuarios', localField: 'a.criador_id', foreignField: '_id', as: 'vend' } },
      { $unwind: '$vend' },
      {
        $lookup: {
          from: 'avaliacoes', localField: '_id', foreignField: 'venda_id', as: 'aval',
          pipeline: [{ $match: { autor_id: usuario } }, { $project: { _id: 1 } }],
        },
      },
      { $set: { ja_avaliou: { $gt: [{ $size: '$aval' }, 0] } } },
      { $sort: { data_venda: -1 } },
      {
        $project: {
          _id: 0, venda_id: '$_id', protocolo: '$protocolo_venda', data_venda: 1, valor: '$valor_venda',
          status_venda: 1, ...camposDoItem,
          vendedor_id: '$vend._id', vendedor: '$vend.apelido',
          metodo_pagamento: '$pagamento.metodo_pagamento', status_pagamento: '$pagamento.status_pagamento',
          chave_nota_fiscal: { $ifNull: ['$nota_fiscal.chave', null] },
          ja_avaliou: 1,
          pode_avaliar: { $and: [{ $eq: ['$status_venda', 'concluida'] }, { $not: ['$ja_avaliou'] }] },
        },
      },
    ]).toArray(),

  // Aba Encerrados: anuncios cancelados e expirados do usuario.
  anuncios_encerrados: (db, [usuario]) => anunciosDoUsuario(db, usuario, ENCERRADOS),

  // Botao Cancelar: so o criador, so anuncio aberto. Nenhuma linha =
  // anuncio inexistente, de outro usuario ou ja encerrado. Com venda
  // pendente o cancelamento e recusado (trg_transicao_anuncio no T1).
  cancelar_anuncio: async (db, [anuncioId, usuario], { cliente }) => {
    const session = cliente.startSession();
    try {
      let linhas = [];
      await session.withTransaction(async () => {
        linhas = [];
        const filtro = { _id: anuncioId, criador_id: usuario, status_anuncio: { $in: ABERTOS } };
        const anuncio = await db.collection('anuncios').findOne(filtro, { session });
        if (!anuncio) return;
        const pendente = await db.collection('vendas')
          .findOne({ anuncio_id: anuncioId, status_venda: 'pendente' }, { session });
        if (pendente) throw new ErroApi(422, 'Este anúncio tem uma venda pendente e não pode ser encerrado.');
        // update condicional: dois pedidos ao mesmo tempo nao cancelam duas vezes
        const r = await db.collection('anuncios').updateOne(filtro, { $set: { status_anuncio: 'cancelado' } }, { session });
        if (r.modifiedCount === 1) linhas = [{ anuncio_id: anuncioId }];
      });
      return linhas;
    } finally {
      await session.endSession();
    }
  },

  // Janela Avaliar vendedor (fn_avaliar_venda + trigger 7 do T1).
  // Devolve o ticket TKT-AAAA-NNNN; recusas nao gastam numero de ticket.
  avaliar_vendedor: async (db, [vendaId, autor, nota, comentario], { cliente }) => {
    const session = cliente.startSession();
    try {
      let ticket = null;
      await session.withTransaction(async () => {
        const venda = await db.collection('vendas').findOne({ _id: vendaId }, { session });
        const anuncio = venda && await db.collection('anuncios').findOne({ _id: venda.anuncio_id }, { session });
        if (!venda || !anuncio) throw new ErroApi(422, 'Compra não encontrada.');

        // o avaliado e a outra parte da venda
        let avaliado = null;
        if (autor === venda.comprador_id) avaliado = anuncio.criador_id;
        else if (autor === anuncio.criador_id) avaliado = venda.comprador_id;
        if (avaliado === null) throw new ErroApi(422, 'Só quem participou da venda pode avaliá-la.');

        // CHECKs da tabela avaliacao
        if (!(nota >= 1 && nota <= 5)) throw new ErroApi(400, 'A nota precisa ser de 1 a 5.');
        if (autor === avaliado) throw new ErroApi(400, 'Ninguém pode avaliar a si mesmo.');

        // regras do trigger 7
        const agora = new Date();
        if (venda.status_venda !== 'concluida') throw new ErroApi(422, 'Só é possível avaliar uma compra concluída.');
        if (agora < venda.data_venda) throw new ErroApi(422, 'A avaliacao nao pode ser anterior a venda.');
        const jaAvaliou = await db.collection('avaliacoes').findOne({ venda_id: vendaId, autor_id: autor }, { session });
        if (jaAvaliou) throw new ErroApi(422, 'Você já avaliou esta compra.');

        const id = await proximo(db, 'avaliacao', session);
        ticket = numeroProtocolo('TKT', agora, await proximo(db, 'ticket_avaliacao', session));
        await db.collection('avaliacoes').insertOne({
          _id: id, ticket_avaliacao: ticket, autor_id: autor, avaliado_id: avaliado,
          data_avaliacao: agora, comentario: limparComentario(comentario), nota, venda_id: vendaId,
        }, { session });
      });
      return [{ ticket }];
    } catch (err) {
      // indice unico (venda_id, autor_id): outro pedido igual chegou antes
      if (err.code === 11000) throw new ErroApi(422, 'Você já avaliou esta compra.');
      throw err;
    } finally {
      await session.endSession();
    }
  },
};
