// Casos de teste da pagina detalhe_skin e da janela Comprar.
// Ordem dos parametros de ofertas_do_modelo: modelo, desgastes, stattrak,
// souvenir, com_adesivos, ordenar, usuario.
export default async function casos(amb) {
  const lista = [];
  const linhas = async (sql) => (await amb.pg.query(sql)).rows;

  const modelos = (await linhas('SELECT id FROM item_catalogo ORDER BY id')).map((l) => l.id);
  const comOfertas = (await linhas('SELECT DISTINCT modelo_id FROM vw_ofertas_ativas ORDER BY 1')).map((l) => l.modelo_id);
  const usuarios = (await linhas('SELECT id FROM usuario ORDER BY id')).map((l) => l.id);

  // Cabecalho, historico e grafico de todos os modelos, e de um que nao existe
  for (const m of [...modelos, 9999]) {
    lista.push({ nome: 'detalhe_modelo', params: [m], descricao: `modelo ${m}` });
    lista.push({ nome: 'historico_vendas_modelo', params: [m], descricao: `modelo ${m}` });
    lista.push({ nome: 'precos_por_mes_modelo', params: [m], descricao: `modelo ${m}` });
  }

  // Ofertas: sem filtro e por float em todo modelo com oferta
  for (const m of comOfertas) {
    lista.push({ nome: 'ofertas_do_modelo', params: [m, null, null, null, null, 'preco', null], descricao: `modelo ${m}` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, null, null, null, null, 'float', null], descricao: `modelo ${m}, por float` });
  }

  // Cada filtro nos modelos com oferta que passa nele, e num modelo sem
  const modelosCom = async (condicao) => (await linhas(`SELECT DISTINCT oa.modelo_id AS id
      FROM vw_ofertas_ativas oa JOIN equipamento e ON e.item_instancia_id = oa.item_id
     WHERE ${condicao} ORDER BY 1`)).map((l) => l.id);
  const filtros = [
    ['StatTrak', 'e.stattrak_flag', [null, true, null, null]],
    ['Souvenir', 'e.souvenir_flag', [null, null, true, null]],
    ['com adesivos', 'EXISTS (SELECT 1 FROM aplicacao_cosmetico ac WHERE ac.equipamento_id = oa.item_id)', [null, null, null, true]],
  ];
  for (const d of ['FN', 'MW', 'FT', 'WW', 'BS']) filtros.push([d, `fn_desgaste(e.float_value) = '${d}'`, [[d], null, null, null]]);
  for (const [nome, condicao, filtro] of filtros) {
    const com = await modelosCom(condicao);
    const sem = comOfertas.find((m) => !com.includes(m));
    for (const m of [...com, sem]) {
      lista.push({ nome: 'ofertas_do_modelo', params: [m, ...filtro, 'float', null], descricao: `modelo ${m}, ${nome}` });
    }
  }

  // Varios filtros juntos
  for (const m of [2, 4, 5, 6, 23, 24, 29, 41, 46, 53, 58, 60]) {
    lista.push({ nome: 'ofertas_do_modelo', params: [m, ['FN', 'MW', 'FT', 'WW', 'BS'], true, null, null, 'preco', 7], descricao: `modelo ${m}, desgastes e StatTrak` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, ['FT', 'WW', 'BS'], null, true, null, 'float', 9], descricao: `modelo ${m}, desgastes e Souvenir` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, ['FN', 'MW', 'FT'], null, null, true, 'preco', 12], descricao: `modelo ${m}, desgastes e adesivos` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, ['FN', 'MW'], null, null, null, 'float', 2], descricao: `modelo ${m}, FN e MW` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, ['FT', 'WW', 'BS'], null, null, null, 'preco', 4], descricao: `modelo ${m}, FT, WW e BS` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, ['FN', 'MW', 'FT'], true, null, true, 'float', 3], descricao: `modelo ${m}, varios filtros` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, null, true, true, true, 'preco', 1], descricao: `modelo ${m}, todos os filtros` });
  }
  // Consumivel e cosmetico nao tem desgaste nem StatTrak: os filtros os tiram
  lista.push({ nome: 'ofertas_do_modelo', params: [18, ['FN', 'MW', 'FT', 'WW', 'BS'], null, null, null, 'preco', null], descricao: 'consumivel com filtro de desgaste' });
  lista.push({ nome: 'ofertas_do_modelo', params: [71, null, true, null, null, 'float', null], descricao: 'cosmetico com filtro StatTrak' });
  // "e_minha" para os 12 usuarios em modelos com varias ofertas
  for (const m of [2, 18, 46, 60, 71]) {
    for (const u of usuarios) {
      lista.push({ nome: 'ofertas_do_modelo', params: [m, null, null, null, null, 'preco', u], descricao: `modelo ${m}, usuario ${u}` });
    }
  }
  lista.push({ nome: 'ofertas_do_modelo', params: [1, null, null, null, null, 'preco', 1], descricao: 'modelo sem ofertas' });
  lista.push({ nome: 'ofertas_do_modelo', params: [9999, null, null, null, null, 'float', null], descricao: 'modelo inexistente' });

  // ---- Compra -------------------------------------------------------
  // Oferta de uma arma com cosmetico aplicado (os cosmeticos vao junto)
  const [alvo] = await linhas(`SELECT oa.anuncio_id, oa.vendedor_id, oa.modelo_id
                                 FROM vw_ofertas_ativas oa
                                WHERE NOT oa.reservada
                                  AND EXISTS (SELECT 1 FROM aplicacao_cosmetico ac WHERE ac.equipamento_id = oa.item_id)
                                ORDER BY oa.anuncio_id LIMIT 1`);
  const comprador = usuarios.find((u) => u !== alvo.vendedor_id);
  // Outra oferta, de um consumivel, para uma segunda compra
  const [outra] = await linhas(`SELECT oa.anuncio_id, oa.vendedor_id, oa.modelo_id
                                  FROM vw_ofertas_ativas oa
                                  JOIN consumivel k ON k.item_instancia_id = oa.item_id
                                 WHERE NOT oa.reservada AND oa.modelo_id <> ${alvo.modelo_id}
                                 ORDER BY oa.anuncio_id LIMIT 1`);
  const comprador2 = usuarios.find((u) => u !== outra.vendedor_id && u !== comprador);
  const vendido = await amb.id("SELECT id FROM anuncio WHERE status_anuncio = 'vendido' ORDER BY id LIMIT 1");
  const cancelado = await amb.id("SELECT id FROM anuncio WHERE status_anuncio IN ('cancelado', 'expirado') ORDER BY id LIMIT 1");
  const reservado = await amb.id('SELECT anuncio_id FROM vw_ofertas_ativas WHERE reservada ORDER BY 1 LIMIT 1');
  // Oferta usada nos casos que mudam o anuncio ou o item por um momento
  const [teste] = await linhas(`SELECT a.id, a.item_instancia_id AS item, a.criador_id, a.data_expiracao::TEXT AS expira
                                  FROM vw_ofertas_ativas oa JOIN anuncio a ON a.id = oa.anuncio_id
                                 WHERE NOT oa.reservada AND oa.anuncio_id NOT IN (${alvo.anuncio_id}, ${outra.anuncio_id})
                                 ORDER BY a.id LIMIT 1`);
  const compradorTeste = usuarios.find((u) => u !== teste.criador_id);
  const { deSaoPaulo } = await import('../../src/consultas/apoio.js');

  // Antes da compra: os dois anuncios aparecem nas ofertas
  lista.push({ nome: 'ofertas_do_modelo', params: [alvo.modelo_id, null, null, null, null, 'preco', comprador], descricao: 'antes da compra' });

  // Recusas (nenhuma deve gastar protocolo nem numero de nota)
  lista.push({ nome: 'comprar_anuncio', params: [999999, comprador, 'pix'], descricao: 'anuncio inexistente' });
  lista.push({ nome: 'comprar_anuncio', params: [alvo.anuncio_id, alvo.vendedor_id, 'pix'], descricao: 'proprio anuncio' });
  lista.push({ nome: 'comprar_anuncio', params: [vendido, comprador, 'pix'], descricao: 'anuncio ja vendido' });
  lista.push({ nome: 'comprar_anuncio', params: [cancelado, comprador, 'boleto'], descricao: 'anuncio encerrado' });
  lista.push({ nome: 'comprar_anuncio', params: [reservado, comprador, 'pix'], descricao: 'anuncio reservado (venda pendente)' });
  lista.push({ nome: 'comprar_anuncio', params: [alvo.anuncio_id, comprador, 'cheque'], descricao: 'forma de pagamento invalida' });
  lista.push({ nome: 'comprar_anuncio', params: [alvo.anuncio_id, 9999, 'pix'], descricao: 'comprador inexistente' });

  // Anuncio vencido: a validade vai para logo depois da publicacao nos dois bancos
  lista.push({
    nome: 'comprar_anuncio', descricao: 'anuncio vencido',
    params: async () => {
      await amb.pg.query("UPDATE anuncio SET data_expiracao = data_publicacao + INTERVAL '1 second' WHERE id = $1", [teste.id]);
      const a = await amb.db.collection('anuncios').findOne({ _id: teste.id });
      await amb.db.collection('anuncios').updateOne({ _id: teste.id }, { $set: { data_expiracao: new Date(a.data_publicacao.getTime() + 1000) } });
      return [teste.id, compradorTeste, 'pix'];
    },
  });
  // Item que deixou de ser negociavel (a validade volta ao normal antes)
  lista.push({
    nome: 'comprar_anuncio', descricao: 'item nao negociavel',
    params: async () => {
      await amb.pg.query('UPDATE anuncio SET data_expiracao = $2::TIMESTAMP WHERE id = $1', [teste.id, teste.expira]);
      await amb.db.collection('anuncios').updateOne({ _id: teste.id }, { $set: { data_expiracao: deSaoPaulo(teste.expira) } });
      await amb.pg.query('UPDATE item_instancia SET tradable_flag = FALSE WHERE id = $1', [teste.item]);
      await amb.db.collection('itens').updateOne({ _id: teste.item }, { $set: { tradable_flag: false } });
      return [teste.id, compradorTeste, 'pix'];
    },
  });
  // O item volta a ser negociavel: a oferta aparece como antes
  lista.push({
    nome: 'detalhe_modelo', descricao: 'oferta de teste restaurada',
    params: async () => {
      await amb.pg.query('UPDATE item_instancia SET tradable_flag = TRUE WHERE id = $1', [teste.item]);
      await amb.db.collection('itens').updateOne({ _id: teste.item }, { $set: { tradable_flag: true } });
      return [await amb.id('SELECT item_catalogo_id FROM item_instancia WHERE id = $1', [teste.item])];
    },
  });

  // Compras que dao certo: mesmo id de venda, protocolo e chave da nota
  lista.push({ nome: 'comprar_anuncio', params: [alvo.anuncio_id, comprador, 'pix'], descricao: 'compra de arma com cosmetico' });
  lista.push({ nome: 'comprar_anuncio', params: [alvo.anuncio_id, comprador2, 'pix'], descricao: 'mesmo anuncio de novo' });
  lista.push({ nome: 'comprar_anuncio', params: [outra.anuncio_id, comprador2, 'cartao_credito'], descricao: 'segunda compra' });
  lista.push({ nome: 'comprar_anuncio', params: [outra.anuncio_id, comprador, 'saldo_steam'], descricao: 'segundo anuncio ja vendido' });

  // Leituras depois das compras
  for (const m of [alvo.modelo_id, outra.modelo_id]) {
    lista.push({ nome: 'detalhe_modelo', params: [m], descricao: `modelo ${m} depois da compra` });
    lista.push({ nome: 'historico_vendas_modelo', params: [m], descricao: `modelo ${m} depois da compra` });
    lista.push({ nome: 'precos_por_mes_modelo', params: [m], descricao: `modelo ${m} depois da compra` });
    lista.push({ nome: 'ofertas_do_modelo', params: [m, null, null, null, null, 'float', comprador], descricao: `modelo ${m} depois da compra` });
  }

  return lista;
}
