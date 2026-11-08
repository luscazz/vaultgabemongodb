// Consultas da pagina detalhe_skin e da janela Comprar (antes em detalhe_skin.sql).
import { Decimal128 } from 'mongodb';
import { ErroApi } from '../erros.js';
import {
  FUSO, decimal, exprArredondar, exprDia, exprNomeDesgaste, numeroProtocolo, proximo, textoDia,
} from './apoio.js';
import { mediaVendasComparaveis, ofertasAtivas, reputacoes, vendasConcluidas } from './visoes.js';

const METODOS = ['pix', 'cartao_credito', 'cartao_debito', 'boleto', 'saldo_steam'];

// Campo que pode faltar no documento (ex.: float de um consumivel) vira null.
const ouNulo = (campo) => ({ $ifNull: [campo, null] });

// Chave de acesso NF-e de 44 digitos (fn_gerar_chave_nfe no T1): UF, AAMM,
// CNPJ do emitente, modelo, serie, numero, tipo de emissao, codigo e o
// digito verificador (modulo 11, pesos 2 a 9 da direita para a esquerda).
function gerarChaveNfe(numero, data) {
  const dia = textoDia(data); // AAAA-MM-DD em Sao Paulo
  const n = String(numero);
  const base = `35${dia.slice(2, 4)}${dia.slice(5, 7)}14200166000187` + '55' + '001'
    + n.padStart(9, '0').slice(0, 9) + '1' + n.padStart(8, '0').slice(0, 8); // lpad corta o excesso
  let soma = 0, peso = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += Number(base[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return base + (resto < 2 ? 0 : 11 - resto);
}

export default {
  // Cabecalho da pagina: dados do modelo, menor preco e resumo das vendas.
  // menor_preco e ofertas contam so o que pode ser comprado (sem as reservadas).
  detalhe_modelo: async (db, [modeloId]) => {
    const m = await db.collection('catalogo').findOne({ _id: modeloId });
    if (!m) return [];

    // tipo: equipamento tem float; senao, cosmetico se algum exemplar e cosmetico
    let tipo = 'consumivel';
    if (m.float_min !== null && m.float_min !== undefined) tipo = 'equipamento';
    else if (await db.collection('itens').findOne({ modelo_id: modeloId, tipo: 'cosmetico' })) tipo = 'cosmetico';

    const [ofe] = await db.collection('anuncios').aggregate([
      ...ofertasAtivas(),
      { $match: { modelo_id: modeloId, reservada: false } },
      { $group: { _id: null, menor_preco: { $min: '$preco' }, ofertas: { $sum: 1 } } },
    ]).toArray();

    const [ven] = await db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $match: { modelo_id: modeloId } },
      { $group: { _id: null, media: { $avg: { $toDecimal: '$valor' } }, vendas: { $sum: 1 }, ultima_venda: { $max: '$data_venda' } } },
      { $project: { preco_medio: exprArredondar('$media', 2), vendas: 1, ultima_venda: 1 } },
    ]).toArray();

    return [{
      id: m._id,
      nome: m.nome_item,
      descricao: m.descricao ?? null,
      imagem: m.imagem_base ?? null,
      categoria: m.categoria.nome,
      raridade: m.raridade.nome,
      cor_raridade: m.raridade.cor,
      colecao: m.colecao?.nome ?? null,
      lancamento_colecao: textoDia(m.colecao?.data_lancamento),
      float_min: m.float_min ?? null,
      float_max: m.float_max ?? null,
      tipo,
      menor_preco: ofe?.menor_preco ?? null,
      ofertas: ofe?.ofertas ?? 0,
      preco_medio: ven?.preco_medio ?? null,
      vendas: ven?.vendas ?? 0,
      ultima_venda: ven?.ultima_venda ?? null,
    }];
  },

  // Tabela "Anuncios ativos": cada oferta (inclusive as reservadas) com o
  // item, a reputacao do vendedor e a analise de preco (diferenca para a
  // media das vendas comparaveis; base_media diz se e da versao ou do modelo).
  // Parametros: modelo, desgastes, stattrak, souvenir, com_adesivos,
  // ordenar ('preco' ou 'float') e usuario (marca as proprias ofertas).
  ofertas_do_modelo: async (db, [modeloId, desgastes, stattrak, souvenir, comAdesivos, ordenar, usuario]) => {
    // Media comparavel de cada item e reputacao de cada vendedor (mesmas
    // funcoes da janela Novo anuncio e do perfil)
    const base = await db.collection('anuncios').aggregate([...ofertasAtivas(), { $match: { modelo_id: modeloId } }]).toArray();
    const medias = [];
    for (const o of base) {
      const m = await mediaVendasComparaveis(db, o.item_id);
      medias.push({ item_id: o.item_id, preco_medio: decimal(m.preco_medio), vendas: m.vendas, base: m.base });
    }
    const reps = await reputacoes(db, [...new Set(base.map((o) => o.vendedor_id))]);
    const listaReps = [...reps].map(([id, r]) => ({ usuario_id: id, nota_media: r.nota_media, avaliacoes: r.avaliacoes }));

    // Filtros da oferta (null = desligado)
    const filtro = { modelo_id: modeloId };
    if (desgastes) filtro['it.equipamento.desgaste'] = { $in: desgastes };
    if (stattrak === true) filtro['it.equipamento.stattrak_flag'] = true;
    if (souvenir === true) filtro['it.equipamento.souvenir_flag'] = true;
    if (comAdesivos === true) filtro['it.equipamento.cosmeticos_aplicados.0'] = { $exists: true };

    // 'float': menor float primeiro, sem float no fim; depois o preco
    const ordem = ordenar === 'float'
      ? { sem_float: 1, 'it.equipamento.float_value': 1, preco: 1, anuncio_id: 1 }
      : { preco: 1, anuncio_id: 1 };

    const e = '$it.equipamento';
    return db.collection('anuncios').aggregate([
      ...ofertasAtivas(),
      { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'it' } },
      { $unwind: '$it' },
      { $match: filtro },
      { $lookup: { from: 'usuarios', localField: 'vendedor_id', foreignField: '_id', as: 'u' } },
      { $unwind: '$u' },
      // Nomes dos cosmeticos aplicados na arma
      {
        $lookup: {
          from: 'itens', localField: 'it.equipamento.cosmeticos_aplicados.cosmetico_id', foreignField: '_id', as: 'cos',
          pipeline: [
            { $lookup: { from: 'catalogo', localField: 'modelo_id', foreignField: '_id', as: 'cm' } },
            { $unwind: '$cm' },
            { $project: { _id: 0, nome: '$cm.nome_item' } },
          ],
        },
      },
      {
        $set: {
          sem_float: { $cond: [{ $eq: [ouNulo(`${e}.float_value`), null] }, 1, 0] },
          m: { $first: { $filter: { input: { $literal: medias }, cond: { $eq: ['$$this.item_id', '$item_id'] } } } },
          rep: { $first: { $filter: { input: { $literal: listaReps }, cond: { $eq: ['$$this.usuario_id', '$vendedor_id'] } } } },
        },
      },
      { $sort: ordem },
      {
        $project: {
          _id: 0,
          anuncio_id: 1,
          preco: 1,
          data_publicacao: 1,
          data_expiracao: 1,
          item_id: 1,
          numero_inspecao: 1,
          float_value: ouNulo(`${e}.float_value`),
          desgaste: ouNulo(`${e}.desgaste`),
          desgaste_nome: exprNomeDesgaste(`${e}.desgaste`),
          paint_seed: ouNulo(`${e}.paint_seed`),
          stattrak: ouNulo(`${e}.stattrak_flag`),
          souvenir: ouNulo(`${e}.souvenir_flag`),
          // nomes em ordem alfabetica (por byte, como no T1), separados por virgula
          cosmeticos_aplicados: {
            $cond: [
              { $eq: [{ $size: '$cos' }, 0] }, null,
              {
                $reduce: {
                  input: { $sortArray: { input: '$cos.nome', sortBy: 1 } }, initialValue: null,
                  in: { $cond: [{ $eq: ['$$value', null] }, '$$this', { $concat: ['$$value', ', ', '$$this'] }] },
                },
              },
            ],
          },
          tipo_cosmetico: ouNulo('$it.cosmetico.tipo_cosmetico'),
          tipo_consumivel: ouNulo('$it.consumivel.tipo_consumivel'),
          lacrado: ouNulo('$it.consumivel.lacrado'),
          cargas_restantes: ouNulo('$it.consumivel.cargas_restantes'),
          vendedor_id: 1,
          vendedor: ouNulo('$u.apelido'),
          vendedor_steam_guard: '$u.steam_guard_ativo',
          nota_vendedor: ouNulo('$rep.nota_media'),
          avaliacoes_vendedor: { $ifNull: ['$rep.avaliacoes', 0] },
          e_minha: usuario === null || usuario === undefined ? { $literal: false } : { $eq: ['$vendedor_id', usuario] },
          reservada: 1,
          preco_medio_comparavel: exprArredondar('$m.preco_medio', 2),
          vendas_comparaveis: '$m.vendas',
          base_media: '$m.base',
          diferenca_media_pct: exprArredondar(
            { $multiply: [{ $divide: [{ $subtract: ['$preco', '$m.preco_medio'] }, '$m.preco_medio'] }, 100] }, 1,
          ),
        },
      },
    ]).toArray();
  },

  // Tabela "Historico de vendas": vendas concluidas do modelo, da mais recente.
  historico_vendas_modelo: (db, [modeloId]) =>
    db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $match: { modelo_id: modeloId } },
      { $lookup: { from: 'usuarios', localField: 'vendedor_id', foreignField: '_id', as: 'vend' } },
      { $unwind: '$vend' },
      { $lookup: { from: 'usuarios', localField: 'comprador_id', foreignField: '_id', as: 'comp' } },
      { $unwind: '$comp' },
      { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'it' } },
      { $unwind: '$it' },
      { $sort: { data_venda: -1, venda_id: -1 } },
      {
        $project: {
          protocolo: 1,
          data_venda: 1,
          valor: 1,
          float_value: ouNulo('$it.equipamento.float_value'),
          desgaste: ouNulo('$it.equipamento.desgaste'),
          vendedor: ouNulo('$vend.apelido'),
          comprador: ouNulo('$comp.apelido'),
        },
      },
    ]).toArray(),

  // Grafico "preco ao longo do tempo": um ponto por mes (de Sao Paulo) com vendas.
  precos_por_mes_modelo: (db, [modeloId]) =>
    db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $match: { modelo_id: modeloId } },
      {
        $group: {
          _id: { $dateTrunc: { date: '$data_venda', unit: 'month', timezone: FUSO } },
          media: { $avg: { $toDecimal: '$valor' } },
          menor_preco: { $min: '$valor' },
          maior_preco: { $max: '$valor' },
          vendas: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      {
        $project: {
          _id: 0, mes: exprDia('$_id'), preco_medio: exprArredondar('$media', 2),
          menor_preco: 1, maior_preco: 1, vendas: 1,
        },
      },
    ]).toArray(),

  // Janela Comprar: compra completa e atomica (fn_comprar_anuncio no T1).
  // Cria a venda concluida com o pagamento aprovado e a nota fiscal, marca
  // o anuncio como vendido e passa o item (e os cosmeticos aplicados nele)
  // ao comprador. Parametros: anuncio, comprador, metodo.
  comprar_anuncio: async (db, [anuncioId, compradorId, metodo], { cliente }) => {
    let resultado;
    const session = cliente.startSession();
    try {
      await session.withTransaction(async () => {
        const anuncio = await db.collection('anuncios').findOne({ _id: anuncioId }, { session });
        if (!anuncio) throw new ErroApi(422, 'Anúncio não encontrado.');
        if (anuncio.status_anuncio !== 'ativo') throw new ErroApi(422, 'Este anúncio não está mais à venda.');
        const agora = new Date();
        if (anuncio.data_expiracao <= agora) throw new ErroApi(422, 'Este anúncio já venceu.');
        if (await db.collection('vendas').findOne({ anuncio_id: anuncioId }, { session })) {
          throw new ErroApi(422, 'Este anúncio já tem uma venda em andamento.');
        }

        const item = await db.collection('itens').findOne({ _id: anuncio.item_id }, { session });
        if (!item || item.proprietario_id !== anuncio.criador_id || item.status_item !== 'disponivel' || !item.tradable_flag) {
          throw new ErroApi(422, 'O item deste anúncio não está mais disponível.');
        }

        // Id da venda fora da transacao, como o SERIAL do T1: a sequencia
        // nao volta atras, entao uma compra recusada daqui em diante gasta o id
        const vendaId = await proximo(db, 'venda');

        // Regras conferidas ao gravar a venda no T1 (trigger 2, FK e CHECK)
        if (compradorId === anuncio.criador_id) throw new ErroApi(422, 'Você não pode comprar o seu próprio anúncio.');
        if (!(await db.collection('usuarios').findOne({ _id: compradorId }, { session }))) {
          throw new ErroApi(400, 'Os dados enviados são inválidos.');
        }
        if (!METODOS.includes(metodo)) throw new ErroApi(400, 'Forma de pagamento inválida.');

        // Protocolo e nota so depois das regras: compra recusada nao gasta numero
        const numero = await proximo(db, 'protocolo_venda', session);
        const protocolo = numeroProtocolo('VND', agora, numero);
        const chave = gerarChaveNfe(numero, agora);
        const notaId = await proximo(db, 'nota_fiscal', session);

        await db.collection('vendas').insertOne({
          _id: vendaId, protocolo_venda: protocolo, anuncio_id: anuncioId, comprador_id: compradorId,
          data_venda: agora, valor_venda: anuncio.preco, status_venda: 'concluida',
          pagamento: { metodo_pagamento: metodo, valor: anuncio.preco, data_pagamento: agora, status_pagamento: 'aprovado' },
          nota_fiscal: { id: notaId, chave, data_emissao: agora, valor_total: anuncio.preco },
        }, { session });

        // So muda se ainda estiver ativo: duas compras ao mesmo tempo nao passam
        const r = await db.collection('anuncios').updateOne(
          { _id: anuncioId, status_anuncio: 'ativo' }, { $set: { status_anuncio: 'vendido' } }, { session },
        );
        if (r.modifiedCount !== 1) throw new ErroApi(422, 'Este anúncio não está mais à venda.');

        await db.collection('itens').updateOne(
          { _id: item._id, proprietario_id: anuncio.criador_id }, { $set: { proprietario_id: compradorId } }, { session },
        );
        // Cosmeticos aplicados acompanham a arma (trigger 4 no T1)
        const cosmeticos = (item.equipamento?.cosmeticos_aplicados ?? []).map((c) => c.cosmetico_id);
        if (cosmeticos.length) {
          await db.collection('itens').updateMany(
            { _id: { $in: cosmeticos }, proprietario_id: { $ne: compradorId } },
            { $set: { proprietario_id: compradorId } }, { session },
          );
        }

        resultado = { venda_id: vendaId, protocolo, chave_nota_fiscal: chave };
      });
    } finally {
      await session.endSession();
    }
    return [resultado];
  },
};
