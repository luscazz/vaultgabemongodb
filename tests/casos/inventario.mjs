// Casos de teste da pagina inventario e da janela Novo anuncio.
const USUARIOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const TIPOS = [null, 'equipamento', 'cosmetico', 'consumivel'];

// Primeiro item que atende a condicao (SQL no lado do PostgreSQL).
const itemOnde = (amb, condicao) => amb.id(`
  SELECT i.id FROM item_instancia i
    LEFT JOIN equipamento e ON e.item_instancia_id = i.id
   WHERE ${condicao} ORDER BY i.id LIMIT 1`);

// Item livre para anunciar: disponivel, negociavel e sem anuncio aberto.
const LIVRE = `i.status_item = 'disponivel' AND i.tradable_flag
  AND NOT EXISTS (SELECT 1 FROM anuncio a WHERE a.item_instancia_id = i.id AND a.status_anuncio IN ('pendente', 'ativo'))
  AND NOT EXISTS (SELECT 1 FROM aplicacao_cosmetico ac WHERE ac.cosmetico_id = i.id)`;

export default async function casos(amb) {
  const lista = [];

  // --- resumo_inventario: todos os usuarios e um que nao existe
  for (const u of USUARIOS) lista.push({ nome: 'resumo_inventario', params: [u], descricao: `usuario ${u}` });
  lista.push({ nome: 'resumo_inventario', params: [999], descricao: 'usuario inexistente' });

  // --- inventario_usuario: todos os usuarios, abas e caixa "so negociaveis"
  for (const u of USUARIOS) {
    for (const tipo of TIPOS) {
      for (const so of [null, true]) {
        lista.push({ nome: 'inventario_usuario', params: [u, tipo, so], descricao: `usuario ${u}, ${tipo ?? 'todos'}${so ? ', negociaveis' : ''}` });
      }
    }
  }
  lista.push({ nome: 'inventario_usuario', params: [1, null, false], descricao: 'negociaveis = false' });
  lista.push({ nome: 'inventario_usuario', params: [999, null, null], descricao: 'usuario inexistente' });

  // --- analise_preco_anuncio
  const itens = (await amb.pg.query('SELECT id FROM item_instancia ORDER BY id')).rows.map((r) => r.id);
  // um a cada 7 itens, com e sem preco digitado
  for (const [n, id] of itens.entries()) {
    if (n % 7 !== 0) continue;
    lista.push({ nome: 'analise_preco_anuncio', params: [id, null], descricao: `item ${id}, sem preco` });
    lista.push({ nome: 'analise_preco_anuncio', params: [id, 99.9], descricao: `item ${id}, R$ 99,90` });
  }
  // item com base 'versao' (2 ou mais vendas da mesma versao)
  const comVersao = await amb.id(`SELECT i.id FROM item_instancia i JOIN equipamento e ON e.item_instancia_id = i.id
    WHERE (SELECT base FROM fn_media_vendas_comparaveis(i.id)) = 'versao' ORDER BY i.id LIMIT 1`);
  lista.push({ nome: 'analise_preco_anuncio', params: [comVersao, 1234.56], descricao: 'base versao' });
  // modelo com menos vendas (sem venda nenhuma, media e diferenca nulas)
  const poucasVendas = await amb.id(`SELECT i.id FROM item_instancia i
    ORDER BY (SELECT vendas FROM fn_media_vendas_comparaveis(i.id)), i.id LIMIT 1`);
  lista.push({ nome: 'analise_preco_anuncio', params: [poucasVendas, 10], descricao: 'modelo com menos vendas' });
  lista.push({ nome: 'analise_preco_anuncio', params: [poucasVendas, null], descricao: 'modelo com menos vendas, sem preco' });
  // modelo com oferta reservada (venda pendente) e item que tem oferta ativa
  const comReserva = await amb.id(`SELECT i.id FROM vw_ofertas_ativas oa JOIN item_instancia i ON i.item_catalogo_id = oa.modelo_id
    WHERE oa.reservada ORDER BY i.id LIMIT 1`);
  if (comReserva) lista.push({ nome: 'analise_preco_anuncio', params: [comReserva, 50], descricao: 'modelo com oferta reservada' });
  const anunciado = await amb.id(`SELECT item_id FROM vw_ofertas_ativas ORDER BY anuncio_id LIMIT 1`);
  lista.push({ nome: 'analise_preco_anuncio', params: [anunciado, 0.01], descricao: 'item com oferta propria' });
  lista.push({ nome: 'analise_preco_anuncio', params: [anunciado, 1000000], descricao: 'preco maximo' });
  lista.push({ nome: 'analise_preco_anuncio', params: [comVersao, 12.345], descricao: 'preco com 3 casas' });
  lista.push({ nome: 'analise_preco_anuncio', params: [999999, 10], descricao: 'item inexistente' });

  // --- publicar_anuncio: itens escolhidos antes de qualquer escrita
  const livreArma = await itemOnde(amb, `${LIVRE} AND e.item_instancia_id IS NOT NULL`);
  const livreOutro = await itemOnde(amb, `${LIVRE} AND e.item_instancia_id IS NULL`);
  const livre3 = await itemOnde(amb, `${LIVRE} AND i.id > ${livreArma} AND i.id <> ${livreOutro}`);
  const dono = (id) => amb.id('SELECT proprietario_id FROM item_instancia WHERE id = $1', [id]);
  const donoArma = await dono(livreArma), donoOutro = await dono(livreOutro), dono3 = await dono(livre3);
  const comAnuncio = await amb.id(`SELECT item_instancia_id FROM anuncio WHERE status_anuncio = 'ativo' ORDER BY id LIMIT 1`);
  const donoComAnuncio = await dono(comAnuncio);
  const consumido = await itemOnde(amb, `i.status_item = 'consumido'`);
  const bloqueado = await itemOnde(amb, `i.status_item = 'bloqueado'`);
  const aplicado = await amb.id('SELECT cosmetico_id FROM aplicacao_cosmetico ORDER BY cosmetico_id LIMIT 1');
  const outroUsuario = donoArma === 1 ? 2 : 1;

  lista.push(
    { nome: 'resumo_inventario', params: [donoArma], descricao: 'antes de publicar' },
    { nome: 'analise_preco_anuncio', params: [livreArma, 80], descricao: 'antes de publicar' },
    // recusas: nenhuma muda o estado (mas gastam o id, como o SERIAL do T1)
    { nome: 'publicar_anuncio', params: [livreArma, outroUsuario, 100, 7], descricao: 'item de outro usuario' },
    { nome: 'publicar_anuncio', params: [livreArma, 999, 100, 7], descricao: 'usuario inexistente' },
    { nome: 'publicar_anuncio', params: [999999, donoArma, 100, 7], descricao: 'item inexistente' },
    { nome: 'publicar_anuncio', params: [consumido, await dono(consumido), 100, 7], descricao: 'item consumido' },
    { nome: 'publicar_anuncio', params: [bloqueado, await dono(bloqueado), 100, 7], descricao: 'item bloqueado (nao negociavel)' },
    { nome: 'publicar_anuncio', params: [aplicado, await dono(aplicado), 100, 7], descricao: 'cosmetico aplicado' },
    { nome: 'publicar_anuncio', params: [bloqueado, outroUsuario === (await dono(bloqueado)) ? 3 : outroUsuario, 100, 7], descricao: 'bloqueado e de outro usuario' },
    { nome: 'publicar_anuncio', params: [comAnuncio, donoComAnuncio, 100, 7], descricao: 'item que ja tem anuncio ativo' },
    { nome: 'publicar_anuncio', params: [livreArma, donoArma, 0, 7], descricao: 'preco zero' },
    { nome: 'publicar_anuncio', params: [livreArma, donoArma, -5, 7], descricao: 'preco negativo' },
    { nome: 'publicar_anuncio', params: [livreArma, donoArma, 100, 0], descricao: 'validade zero' },
    // sucesso
    { nome: 'publicar_anuncio', params: [livreArma, donoArma, 123.45, 7], descricao: 'equipamento, 7 dias' },
    { nome: 'publicar_anuncio', params: [livreArma, donoArma, 150, 14], descricao: 'segundo anuncio aberto do item' },
    { nome: 'publicar_anuncio', params: [livreOutro, donoOutro, 9.99, 14], descricao: 'nao equipamento, 14 dias' },
    { nome: 'publicar_anuncio', params: [livre3, dono3, 1000000, 30], descricao: '30 dias, preco maximo' },
    { nome: 'publicar_anuncio', params: [livre3, outroUsuario === dono3 ? 3 : outroUsuario, 10, 7], descricao: 'anunciado e de outro usuario' },
    // leituras depois das escritas
    { nome: 'resumo_inventario', params: [donoArma], descricao: 'depois de publicar' },
    { nome: 'resumo_inventario', params: [donoOutro], descricao: 'depois de publicar' },
    { nome: 'resumo_inventario', params: [dono3], descricao: 'depois de publicar' },
    { nome: 'inventario_usuario', params: [donoArma, null, null], descricao: 'depois de publicar' },
    { nome: 'inventario_usuario', params: [donoArma, null, true], descricao: 'depois de publicar, negociaveis' },
    { nome: 'inventario_usuario', params: [donoOutro, null, null], descricao: 'depois de publicar' },
    { nome: 'inventario_usuario', params: [dono3, null, null], descricao: 'depois de publicar' },
    { nome: 'analise_preco_anuncio', params: [livreArma, 80], descricao: 'depois de publicar (oferta propria fora)' },
  );
  // outro item do mesmo modelo: a oferta nova entra no menor preco
  const mesmoModelo = await amb.id(`SELECT i.id FROM item_instancia i WHERE i.id <> $1
    AND i.item_catalogo_id = (SELECT item_catalogo_id FROM item_instancia WHERE id = $1) ORDER BY i.id LIMIT 1`, [livreArma]);
  if (mesmoModelo) lista.push({ nome: 'analise_preco_anuncio', params: [mesmoModelo, 80], descricao: 'mesmo modelo, depois de publicar' });
  return lista;
}
