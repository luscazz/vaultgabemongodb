// Consultas da pagina catalogo (antes em catalogo.sql).
import { decimal, exprDia, semAcento } from './apoio.js';
import { ofertasAtivas, vendasConcluidas } from './visoes.js';

// Ordem de texto igual a do PostgreSQL do T1 (por byte, sem collation).
const compararTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Ordem alfabetica sem pesar acento (ORDER BY fn_sem_acento(nome)).
const ordenarPorNome = (linhas) =>
  linhas.sort((a, b) => compararTexto(semAcento(a.nome), semAcento(b.nome)));

// Escapa os caracteres especiais da expressao regular: o texto digitado
// vale como texto (no T1, % e _ nao eram curinga do LIKE).
const escaparRegex = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default {
  // Filtro "Categoria": categorias que tem modelos, com a quantidade.
  listar_categorias: async (db) => {
    const linhas = await db.collection('catalogo').aggregate([
      { $group: { _id: '$categoria.id', nome: { $first: '$categoria.nome' }, modelos: { $sum: 1 } } },
      { $project: { _id: 0, id: '$_id', nome: 1, modelos: 1 } },
    ]).toArray();
    return ordenarPorNome(linhas);
  },

  // Filtro "Raridade": raridades que tem modelos, com a cor e a quantidade.
  listar_raridades: (db) =>
    db.collection('catalogo').aggregate([
      { $group: { _id: '$raridade.id', nome: { $first: '$raridade.nome' }, cor: { $first: '$raridade.cor' }, modelos: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, id: '$_id', nome: 1, cor: 1, modelos: 1 } },
    ]).toArray(),

  // Filtro "Colecao": colecoes com a data de lancamento e a quantidade de modelos.
  listar_colecoes: async (db) => {
    const linhas = await db.collection('catalogo').aggregate([
      { $match: { colecao: { $ne: null } } },
      {
        $group: {
          _id: '$colecao.id', nome: { $first: '$colecao.nome' },
          data_lancamento: { $first: '$colecao.data_lancamento' }, modelos: { $sum: 1 },
        },
      },
      { $project: { _id: 0, id: '$_id', nome: 1, data_lancamento: exprDia('$data_lancamento'), modelos: 1 } },
    ]).toArray();
    return ordenarPorNome(linhas);
  },

  // Busca principal do catalogo: um card por modelo, com o menor preco e o
  // numero de ofertas que podem ser compradas (sem as reservadas).
  // Parametros (null = filtro desligado): busca, categorias, raridades,
  // colecao, preco_min, preco_max, so_a_venda, desgastes, stattrak,
  // souvenir, com_adesivos, ordenar.
  buscar_catalogo: async (db, [busca, categorias, raridades, colecao, precoMin, precoMax,
    soAVenda, desgastes, stattrak, souvenir, comAdesivos, ordenar]) => {
    // Ofertas que podem ser compradas e que atendem os filtros da oferta
    const filtroOferta = {};
    if (precoMin !== null && precoMin !== undefined) filtroOferta.preco = { $gte: decimal(precoMin) };
    if (precoMax !== null && precoMax !== undefined) filtroOferta.preco = { ...filtroOferta.preco, $lte: decimal(precoMax) };
    if (desgastes) filtroOferta['it.equipamento.desgaste'] = { $in: desgastes };
    if (stattrak === true) filtroOferta['it.equipamento.stattrak_flag'] = true;
    if (souvenir === true) filtroOferta['it.equipamento.souvenir_flag'] = true;
    if (comAdesivos === true) filtroOferta['it.equipamento.cosmeticos_aplicados.0'] = { $exists: true };

    const resumoOfertas = await db.collection('anuncios').aggregate([
      ...ofertasAtivas(),
      { $match: { reservada: false } },
      { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'it' } },
      { $unwind: '$it' },
      { $match: filtroOferta },
      { $group: { _id: '$modelo_id', menor_preco: { $min: '$preco' }, ofertas: { $sum: 1 } } },
    ]).toArray();
    const ofertasPorModelo = new Map(resumoOfertas.map((r) => [r._id, r]));

    // Vendas concluidas de cada modelo
    const resumoVendas = await db.collection('vendas').aggregate([
      ...vendasConcluidas(),
      { $group: { _id: '$modelo_id', vendas: { $sum: 1 } } },
    ]).toArray();
    const vendasPorModelo = new Map(resumoVendas.map((r) => [r._id, r.vendas]));

    // Filtros do modelo
    const filtroModelo = {};
    if (busca !== null && busca !== undefined) filtroModelo.nome_busca = { $regex: escaparRegex(semAcento(busca)) };
    if (categorias) filtroModelo['categoria.id'] = { $in: categorias };
    if (raridades) filtroModelo['raridade.id'] = { $in: raridades };
    if (colecao !== null && colecao !== undefined) filtroModelo['colecao.id'] = colecao;
    const modelos = await db.collection('catalogo').find(filtroModelo).toArray();

    // Com qualquer filtro da oferta ligado, so entram modelos com oferta que atende
    const filtroDeOferta = soAVenda === true || precoMin != null || precoMax != null || desgastes != null
      || stattrak === true || souvenir === true || comAdesivos === true;

    const linhas = [];
    for (const m of modelos) {
      const ro = ofertasPorModelo.get(m._id);
      if (filtroDeOferta && !ro) continue;
      linhas.push({
        id: m._id,
        nome: m.nome_item,
        imagem: m.imagem_base,
        categoria: m.categoria.nome,
        raridade: m.raridade.nome,
        cor_raridade: m.raridade.cor,
        colecao: m.colecao ? m.colecao.nome : null,
        menor_preco: ro ? ro.menor_preco : null,
        ofertas: ro ? ro.ofertas : 0,
        vendas: vendasPorModelo.get(m._id) ?? 0,
        nome_busca: m.nome_busca,
      });
    }

    // Ordenacao escolhida; empate (e 'nome') pelo nome sem acento e depois pelo nome
    const preco = (l) => (l.menor_preco === null ? null : Number(l.menor_preco.toString()));
    const ordem = ordenar ?? 'menor_preco';
    const comparar = (a, b) => {
      if (ordem === 'menor_preco' || ordem === 'maior_preco') {
        const pa = preco(a), pb = preco(b);
        if (pa === null && pb !== null) return 1; // sem preco vai para o fim
        if (pa !== null && pb === null) return -1;
        if (pa !== pb) return ordem === 'menor_preco' ? pa - pb : pb - pa;
      }
      if (ordem === 'mais_ofertas' && a.ofertas !== b.ofertas) return b.ofertas - a.ofertas;
      if (ordem === 'mais_vendidas' && a.vendas !== b.vendas) return b.vendas - a.vendas;
      return compararTexto(a.nome_busca, b.nome_busca) || compararTexto(a.nome, b.nome);
    };
    linhas.sort(comparar);
    return linhas.map(({ nome_busca: _, ...linha }) => linha);
  },
};
