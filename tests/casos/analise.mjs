// Casos de teste da pagina analise: filtros [inicio, fim, categoria] e,
// nos rankings, o limite.
const CONSULTAS_FILTRADAS = [
  'indicadores_gerais', 'vendas_por_mes', 'preco_medio_por_raridade',
  'volume_por_categoria', 'mais_negociadas', 'maiores_variacoes',
];

// Periodos (inicio, fim) e a descricao de cada um.
const PERIODOS = [
  [null, null, 'sem filtro'],
  ['2026-01-01', '2026-01-31', 'um mes'],
  ['2026-04-01', '2026-06-30', 'um trimestre'],
  ['2024-01-01', '2024-12-31', 'periodo sem vendas'],
  ['2026-01-06', '2026-01-06', 'um dia com 5 vendas'],
  ['2026-02-06', '2026-02-06', 'dia da venda cancelada'],
  ['2026-12-25', '2026-12-25', 'um dia sem vendas'],
  ['2026-03-01', null, 'so inicio'],
  [null, '2025-12-31', 'so fim'],
  ['2025-11-05', '2026-10-21', 'primeira a ultima venda'],
  ['2025-11-06', '2026-10-20', 'sem o primeiro e o ultimo dia'],
  ['2026-10-01', '2026-11-04', 'ate hoje'],
];

export default async function casos(amb) {
  const lista = [];
  const categorias = (await amb.pg.query('SELECT id FROM categoria_item ORDER BY id')).rows.map((c) => c.id);

  for (const nome of CONSULTAS_FILTRADAS) {
    const limite = nome === 'mais_negociadas' || nome === 'maiores_variacoes' ? [10] : [];
    for (const [inicio, fim, descricao] of PERIODOS) {
      lista.push({ nome, params: [inicio, fim, null, ...limite], descricao });
    }
    for (const c of [...categorias, 999]) {
      lista.push({ nome, params: [null, null, c, ...limite], descricao: `categoria ${c}` });
    }
    // Periodo e categoria juntos
    lista.push({ nome, params: ['2026-01-01', '2026-03-31', 1, ...limite], descricao: 'trimestre + Rifle' });
    lista.push({ nome, params: ['2025-12-01', '2025-12-31', 6, ...limite], descricao: 'mes + Faca' });
    lista.push({ nome, params: ['2026-07-01', null, 8, ...limite], descricao: 'so inicio + Adesivo' });
    lista.push({ nome, params: [null, '2026-02-28', 7, ...limite], descricao: 'so fim + Luva' });
    lista.push({ nome, params: ['2026-01-06', '2026-01-06', 13, ...limite], descricao: 'dia + categoria sem vendas nele' });
  }

  // Limites dos rankings
  for (const nome of ['mais_negociadas', 'maiores_variacoes']) {
    for (const limite of [null, 0, 1, 3, 50, 1000]) {
      lista.push({ nome, params: [null, null, null, limite], descricao: `limite ${limite}` });
    }
    lista.push({ nome, params: ['2026-04-01', '2026-06-30', 2, 5], descricao: 'trimestre + Pistola, limite 5' });
  }

  for (const limite of [10, null, 0, 1, 3, 100]) {
    lista.push({ nome: 'vendedores_mais_bem_avaliados', params: [limite], descricao: `limite ${limite}` });
  }

  return lista;
}
