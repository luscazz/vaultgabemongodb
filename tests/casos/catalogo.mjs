// Casos de teste da pagina catalogo.
const ORDENACOES = ['menor_preco', 'maior_preco', 'mais_ofertas', 'mais_vendidas', 'nome'];
const DESGASTES = ['FN', 'MW', 'FT', 'WW', 'BS'];

// Parametros da busca na ordem da rota; o que nao for informado fica null.
const busca = (f = {}) => [
  f.busca ?? null, f.categorias ?? null, f.raridades ?? null, f.colecao ?? null,
  f.preco_min ?? null, f.preco_max ?? null, f.so_a_venda ?? null, f.desgastes ?? null,
  f.stattrak ?? null, f.souvenir ?? null, f.com_adesivos ?? null,
  f.ordenar === undefined ? 'menor_preco' : f.ordenar,
];
const caso = (descricao, filtros) => ({ nome: 'buscar_catalogo', descricao, params: busca(filtros) });

export default async (amb) => {
  const casos = [
    { nome: 'listar_categorias' },
    { nome: 'listar_raridades' },
    { nome: 'listar_colecoes' },
    caso('sem filtros', {}),
    caso('ordenar null usa menor_preco', { ordenar: null }),
  ];

  // Cada ordenacao, sem filtro e com os filtros da oferta
  for (const ordenar of ORDENACOES) {
    casos.push(caso(`ordenar ${ordenar}`, { ordenar }));
    casos.push(caso(`so a venda, ${ordenar}`, { so_a_venda: true, ordenar }));
    casos.push(caso(`stattrak, ${ordenar}`, { stattrak: true, ordenar }));
    casos.push(caso(`souvenir, ${ordenar}`, { souvenir: true, ordenar }));
    casos.push(caso(`com adesivos, ${ordenar}`, { com_adesivos: true, ordenar }));
    casos.push(caso(`categoria Rifle, ${ordenar}`, { categorias: [1], ordenar }));
    casos.push(caso(`preco 10 a 500, ${ordenar}`, { preco_min: 10, preco_max: 500, ordenar }));
  }

  // Busca por nome: sem diferenciar maiusculas nem acentos; % e _ sao texto
  for (const texto of ['ak', 'AK-47', 'asiimov', 'capsula', 'CÁPSULA', 'cápsula', 'Cápsula de', 'gloves',
    '(Holo)', 'Dreams & ', ' | ', "'", 'lil\' s', '%', '_', 'a%b', '\\', '.', '*', 'xyz inexistente', 'ç', 'É']) {
    casos.push(caso(`busca "${texto}"`, { busca: texto }));
  }
  casos.push(caso('busca "a" mais vendidas', { busca: 'a', ordenar: 'mais_vendidas' }));

  // Cada categoria, raridade e colecao, mais listas e ids inexistentes
  const categorias = (await amb.pg.query('SELECT id FROM categoria_item ORDER BY id')).rows.map((r) => r.id);
  for (const id of categorias) casos.push(caso(`categoria ${id}`, { categorias: [id] }));
  casos.push(caso('categorias 1 e 2', { categorias: [1, 2], ordenar: 'nome' }));
  casos.push(caso('categoria inexistente', { categorias: [999] }));
  casos.push(caso('lista vazia de categorias', { categorias: [] }));

  const raridades = (await amb.pg.query('SELECT id FROM raridade ORDER BY id')).rows.map((r) => r.id);
  for (const id of raridades) casos.push(caso(`raridade ${id}`, { raridades: [id] }));
  casos.push(caso('raridades 5, 6 e 8', { raridades: [5, 6, 8], ordenar: 'maior_preco' }));

  const colecoes = (await amb.pg.query('SELECT id FROM colecao ORDER BY id')).rows.map((r) => r.id);
  for (const id of colecoes) casos.push(caso(`colecao ${id}`, { colecao: id }));
  casos.push(caso('colecao inexistente', { colecao: 999 }));

  // Faixa de preco, inclusive nos limites exatos
  const menor = await amb.id('SELECT min(preco)::text FROM vw_ofertas_ativas WHERE NOT reservada');
  const maior = await amb.id('SELECT max(preco)::text FROM vw_ofertas_ativas WHERE NOT reservada');
  casos.push(
    caso('preco minimo 10', { preco_min: 10 }),
    caso('preco maximo 100', { preco_max: 100 }),
    caso('preco 100 a 1000', { preco_min: 100, preco_max: 1000, ordenar: 'maior_preco' }),
    caso('preco minimo igual ao menor', { preco_min: Number(menor) }),
    caso('preco maximo igual ao menor', { preco_max: Number(menor) }),
    caso('preco minimo igual ao maior', { preco_min: Number(maior) }),
    caso('preco acima de todos', { preco_min: Number(maior) + 0.01 }),
    caso('preco minimo 0', { preco_min: 0 }),
    caso('preco maximo 0', { preco_max: 0 }),
    caso('preco minimo maior que maximo', { preco_min: 500, preco_max: 100 }),
    caso('preco com centavos 19.89', { preco_min: 19.89, preco_max: 19.89 }),
    caso('preco 0.1 a 3.88', { preco_min: 0.1, preco_max: 3.88 }),
  );

  // Desgaste: cada um, combinacoes e todos
  for (const d of DESGASTES) casos.push(caso(`desgaste ${d}`, { desgastes: [d] }));
  casos.push(
    caso('desgastes FN e MW', { desgastes: ['FN', 'MW'], ordenar: 'mais_ofertas' }),
    caso('todos os desgastes', { desgastes: DESGASTES }),
    caso('lista vazia de desgastes', { desgastes: [] }),
  );

  // Combinacoes de filtros
  casos.push(
    caso('Rifle a venda, maior preco', { categorias: [1], so_a_venda: true, ordenar: 'maior_preco' }),
    caso('"ak" FN/MW, mais vendidas', { busca: 'ak', desgastes: ['FN', 'MW'], ordenar: 'mais_vendidas' }),
    caso('Covert StatTrak, mais ofertas', { raridades: [6], stattrak: true, ordenar: 'mais_ofertas' }),
    caso('colecao 15 a partir de 10, nome', { colecao: 15, preco_min: 10, ordenar: 'nome' }),
    caso('StatTrak e Souvenir', { stattrak: true, souvenir: true }),
    caso('StatTrak com adesivos', { stattrak: true, com_adesivos: true }),
    caso('Souvenir FT', { souvenir: true, desgastes: ['FT'] }),
    caso('armas com adesivos ate 1000', { com_adesivos: true, preco_max: 1000, ordenar: 'maior_preco' }),
    caso('pistolas e SMGs Covert a venda', { categorias: [2, 3], raridades: [6], so_a_venda: true }),
    caso('busca "asiimov" Rifle FT', { busca: 'asiimov', categorias: [1], desgastes: ['FT'] }),
    caso('busca "caixa" colecao 15', { busca: 'caixa', colecao: 15, ordenar: 'mais_vendidas' }),
    caso('busca sem resultado e a venda', { busca: 'xyz', so_a_venda: true }),
    caso('todos os filtros ligados', {
      busca: 'a', categorias: [1, 2, 3, 6], raridades: [4, 5, 6], preco_min: 1, preco_max: 100000,
      so_a_venda: true, desgastes: DESGASTES, stattrak: true, souvenir: null, com_adesivos: null, ordenar: 'maior_preco',
    }),
  );

  return casos;
};
