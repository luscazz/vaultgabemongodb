// As 8 buscas apresentadas no relatorio, em SQL (PostgreSQL do T1) e em
// MongoDB. As buscas do Trabalho 3 de BD I nao chegaram a ser feitas; estas
// sao buscas da propria aplicacao, uma para cada padrao de consulta.
// Para ver o resultado das duas versoes: npm run buscas

export const BUSCAS = [
  {
    titulo: 'Skins Covert da categoria Rifle, em ordem alfabética',
    padrao: 'Filtro + ordenação',
    sql: `SELECT ic.nome_item AS skin, c.nome_categoria AS categoria, r.nome_raridade AS raridade
  FROM item_catalogo ic
  JOIN categoria_item c ON c.id = ic.categoria_id
  JOIN raridade r       ON r.id = ic.raridade_id
 WHERE c.nome_categoria = 'Rifle'
   AND r.nome_raridade  = 'Covert'
 ORDER BY ic.nome_item;`,
    mongo: {
      colecao: 'catalogo',
      find: { 'categoria.nome': 'Rifle', 'raridade.nome': 'Covert' },
      projecao: { _id: 0, skin: '$nome_item', categoria: '$categoria.nome', raridade: '$raridade.nome' },
      ordem: { nome_item: 1 },
    },
  },
  {
    titulo: 'Avaliações recebidas pela usuária lari, com o apelido de quem avaliou',
    padrao: 'Junção de 2 tabelas',
    sql: `SELECT av.ticket_avaliacao AS ticket, u.apelido AS autor, av.nota
  FROM avaliacao av
  JOIN usuario u ON u.id = av.autor_id
 WHERE av.avaliado_id = 11            -- lari
 ORDER BY av.data_avaliacao DESC;`,
    mongo: {
      colecao: 'avaliacoes',
      pipeline: [
        { $match: { avaliado_id: 11 } },                  // lari
        { $lookup: { from: 'usuarios', localField: 'autor_id', foreignField: '_id', as: 'autor' } },
        { $unwind: '$autor' },
        { $sort: { data_avaliacao: -1 } },
        { $project: { _id: 0, ticket: '$ticket_avaliacao', autor: '$autor.apelido', nota: '$nota' } },
      ],
    },
  },
  {
    titulo: 'Ofertas ativas da AWP | Asiimov, com o vendedor e a nota média dele',
    padrao: 'Junção de várias tabelas',
    sql: `SELECT a.id AS anuncio, a.preco, u.apelido AS vendedor,
       ROUND(AVG(av.nota), 1) AS nota_media
  FROM anuncio a
  JOIN item_instancia i ON i.id  = a.item_instancia_id
  JOIN item_catalogo ic ON ic.id = i.item_catalogo_id
  JOIN usuario u        ON u.id  = a.criador_id
  LEFT JOIN avaliacao av ON av.avaliado_id = u.id
 WHERE ic.nome_item = 'AWP | Asiimov'
   AND a.status_anuncio = 'ativo'
 GROUP BY a.id, a.preco, u.apelido
 ORDER BY a.preco, a.id;`,
    mongo: {
      colecao: 'anuncios',
      pipeline: [
        { $match: { status_anuncio: 'ativo' } },
        { $lookup: { from: 'itens', localField: 'item_id', foreignField: '_id', as: 'item' } },
        { $unwind: '$item' },
        { $lookup: { from: 'catalogo', localField: 'item.modelo_id', foreignField: '_id', as: 'modelo' } },
        { $unwind: '$modelo' },
        { $match: { 'modelo.nome_item': 'AWP | Asiimov' } },
        { $lookup: { from: 'usuarios', localField: 'criador_id', foreignField: '_id', as: 'vendedor' } },
        { $unwind: '$vendedor' },
        { $lookup: { from: 'avaliacoes', localField: 'criador_id', foreignField: 'avaliado_id', as: 'notas' } },
        { $project: { _id: 0, anuncio: '$_id', preco: '$preco', vendedor: '$vendedor.apelido',
          nota_media: { $round: [{ $avg: '$notas.nota' }, 1] } } },
        { $sort: { preco: 1, anuncio: 1 } },
      ],
    },
  },
  {
    titulo: 'Quantidade de skins por categoria',
    padrao: 'Agrupamento + contagem',
    sql: `SELECT c.nome_categoria AS categoria, COUNT(*) AS skins
  FROM item_catalogo ic
  JOIN categoria_item c ON c.id = ic.categoria_id
 GROUP BY c.nome_categoria
 ORDER BY skins DESC, categoria;`,
    mongo: {
      colecao: 'catalogo',
      pipeline: [
        { $group: { _id: '$categoria.nome', skins: { $sum: 1 } } },
        { $project: { _id: 0, categoria: '$_id', skins: '$skins' } },
        { $sort: { skins: -1, categoria: 1 } },
      ],
    },
  },
  {
    titulo: 'Preço médio de venda por raridade',
    padrao: 'Agrupamento + média',
    sql: `SELECT r.nome_raridade AS raridade, COUNT(*) AS vendas,
       ROUND(AVG(v.valor_venda), 2) AS preco_medio
  FROM venda v
  JOIN anuncio a        ON a.id  = v.anuncio_id
  JOIN item_instancia i ON i.id  = a.item_instancia_id
  JOIN item_catalogo ic ON ic.id = i.item_catalogo_id
  JOIN raridade r       ON r.id  = ic.raridade_id
 WHERE v.status_venda = 'concluida'
 GROUP BY r.nome_raridade
 ORDER BY preco_medio DESC;`,
    mongo: {
      colecao: 'vendas',
      pipeline: [
        { $match: { status_venda: 'concluida' } },
        { $lookup: { from: 'anuncios', localField: 'anuncio_id', foreignField: '_id', as: 'anuncio' } },
        { $unwind: '$anuncio' },
        { $lookup: { from: 'itens', localField: 'anuncio.item_id', foreignField: '_id', as: 'item' } },
        { $unwind: '$item' },
        { $lookup: { from: 'catalogo', localField: 'item.modelo_id', foreignField: '_id', as: 'modelo' } },
        { $unwind: '$modelo' },
        { $group: { _id: '$modelo.raridade.nome', vendas: { $sum: 1 }, preco_medio: { $avg: '$valor_venda' } } },
        { $project: { _id: 0, raridade: '$_id', vendas: '$vendas', preco_medio: { $round: ['$preco_medio', 2] } } },
        { $sort: { preco_medio: -1 } },
      ],
    },
  },
  {
    titulo: 'Vendas e valor total por mês',
    padrao: 'Agrupamento por data',
    sql: `SELECT to_char(date_trunc('month', v.data_venda), 'YYYY-MM') AS mes,
       COUNT(*) AS vendas, SUM(v.valor_venda) AS valor_total
  FROM venda v
 WHERE v.status_venda = 'concluida'
 GROUP BY mes
 ORDER BY mes;`,
    mongo: {
      colecao: 'vendas',
      pipeline: [
        { $match: { status_venda: 'concluida' } },
        { $group: {
          _id: { $dateToString: { date: '$data_venda', format: '%Y-%m', timezone: 'America/Sao_Paulo' } },
          vendas: { $sum: 1 }, valor_total: { $sum: '$valor_venda' } } },
        { $project: { _id: 0, mes: '$_id', vendas: '$vendas', valor_total: '$valor_total' } },
        { $sort: { mes: 1 } },
      ],
    },
  },
  {
    titulo: 'As 5 skins com maior valor vendido',
    padrao: 'Ranking (top 5)',
    sql: `SELECT ic.nome_item AS skin, COUNT(*) AS vendas, SUM(v.valor_venda) AS valor_total
  FROM venda v
  JOIN anuncio a        ON a.id  = v.anuncio_id
  JOIN item_instancia i ON i.id  = a.item_instancia_id
  JOIN item_catalogo ic ON ic.id = i.item_catalogo_id
 WHERE v.status_venda = 'concluida'
 GROUP BY ic.nome_item
 ORDER BY valor_total DESC, skin
 LIMIT 5;`,
    mongo: {
      colecao: 'vendas',
      pipeline: [
        { $match: { status_venda: 'concluida' } },
        { $lookup: { from: 'anuncios', localField: 'anuncio_id', foreignField: '_id', as: 'anuncio' } },
        { $unwind: '$anuncio' },
        { $lookup: { from: 'itens', localField: 'anuncio.item_id', foreignField: '_id', as: 'item' } },
        { $unwind: '$item' },
        { $lookup: { from: 'catalogo', localField: 'item.modelo_id', foreignField: '_id', as: 'modelo' } },
        { $unwind: '$modelo' },
        { $group: { _id: '$modelo.nome_item', vendas: { $sum: 1 }, valor_total: { $sum: '$valor_venda' } } },
        { $project: { _id: 0, skin: '$_id', vendas: '$vendas', valor_total: '$valor_total' } },
        { $sort: { valor_total: -1, skin: 1 } },
        { $limit: 5 },
      ],
    },
  },
  {
    titulo: 'Usuários com nota média, só os que têm 12 ou mais avaliações',
    padrao: 'Filtro sobre o agrupamento (HAVING)',
    sql: `SELECT u.apelido AS usuario, COUNT(*) AS avaliacoes,
       ROUND(AVG(av.nota), 1) AS nota_media
  FROM avaliacao av
  JOIN usuario u ON u.id = av.avaliado_id
 GROUP BY u.apelido
HAVING COUNT(*) >= 12
 ORDER BY nota_media DESC, usuario;`,
    mongo: {
      colecao: 'avaliacoes',
      pipeline: [
        { $group: { _id: '$avaliado_id', avaliacoes: { $sum: 1 }, nota_media: { $avg: '$nota' } } },
        { $match: { avaliacoes: { $gte: 12 } } },           // o HAVING
        { $lookup: { from: 'usuarios', localField: '_id', foreignField: '_id', as: 'usuario' } },
        { $unwind: '$usuario' },
        { $project: { _id: 0, usuario: '$usuario.apelido', avaliacoes: '$avaliacoes', nota_media: { $round: ['$nota_media', 1] } } },
        { $sort: { nota_media: -1, usuario: 1 } },
      ],
    },
  },
];

// Executa a versao MongoDB de uma busca.
export function executarMongo(db, { colecao, find, projecao, ordem, pipeline }) {
  if (pipeline) return db.collection(colecao).aggregate(pipeline).toArray();
  return db.collection(colecao).find(find, { projection: projecao }).sort(ordem).toArray();
}

// Texto da busca MongoDB como se digita no mongosh (para o relatorio).
export function textoMongosh({ colecao, find, projecao, ordem, pipeline }) {
  const js = (v, nivel = 0) => {
    const esp = '  '.repeat(nivel + 1), fim = '  '.repeat(nivel);
    // Cabe numa linha (ate ~88 colunas com o recuo)? Entao fica numa linha so.
    const cabe = (texto) => texto.length + esp.length <= 88 && !texto.includes('\n');
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      const itens = v.map((x) => js(x, nivel + 1));
      const curto = `[${itens.join(', ')}]`;
      return nivel > 0 && cabe(curto) ? curto : `[\n${itens.map((x) => esp + x).join(',\n')}\n${fim}]`;
    }
    if (v && typeof v === 'object') {
      const pares = Object.entries(v).map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`}: ${js(x, nivel + 1)}`);
      const curto = `{ ${pares.join(', ')} }`;
      return cabe(curto) ? curto : `{\n${pares.map((p) => esp + p).join(',\n')}\n${fim}}`;
    }
    return typeof v === 'string' ? `'${v}'` : String(v);
  };
  if (pipeline) return `db.${colecao}.aggregate(${js(pipeline)})`;
  return `db.${colecao}.find(\n  ${js(find, 1)},\n  ${js(projecao, 1)}\n).sort(${js(ordem)})`;
}
