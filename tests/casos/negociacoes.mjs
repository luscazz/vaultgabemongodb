// Casos de teste da pagina negociacoes e da janela Avaliar vendedor.
const USUARIOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const LEITURAS = ['contar_negociacoes', 'anuncios_a_venda', 'anuncios_vendidos', 'compras_do_usuario', 'anuncios_encerrados'];

// As quatro abas e os numeros de um usuario (leitura depois de gravar).
const abas = (usuario, descricao) =>
  LEITURAS.map((nome) => ({ nome, params: [usuario], descricao }));

export default async (amb) => {
  const casos = [];

  // Leituras: todos os usuarios e um que nao existe.
  for (const nome of LEITURAS) {
    for (const u of USUARIOS) casos.push({ nome, params: [u], descricao: `usuario ${u}` });
    casos.push({ nome, params: [999], descricao: 'usuario inexistente' });
  }

  // ---------- cancelar_anuncio
  // Anuncio aberto sem venda pendente, e o mesmo com venda pendente.
  const livre = await amb.id(`SELECT a.id FROM anuncio a
      WHERE a.status_anuncio IN ('pendente','ativo')
        AND NOT EXISTS (SELECT 1 FROM venda v WHERE v.anuncio_id = a.id AND v.status_venda = 'pendente')
      ORDER BY a.id LIMIT 1`);
  const donoLivre = await amb.id('SELECT criador_id FROM anuncio WHERE id = $1', [livre]);
  const outro = donoLivre === 1 ? 2 : 1;
  const reservado = await amb.id(`SELECT a.id FROM anuncio a JOIN venda v ON v.anuncio_id = a.id
      WHERE a.status_anuncio IN ('pendente','ativo') AND v.status_venda = 'pendente' ORDER BY a.id LIMIT 1`);
  const donoReservado = await amb.id('SELECT criador_id FROM anuncio WHERE id = $1', [reservado]);
  const vendido = await amb.id(`SELECT id FROM anuncio WHERE status_anuncio = 'vendido' ORDER BY id LIMIT 1`);
  const donoVendido = await amb.id('SELECT criador_id FROM anuncio WHERE id = $1', [vendido]);
  const encerrado = await amb.id(`SELECT id FROM anuncio WHERE status_anuncio IN ('cancelado','expirado') ORDER BY id LIMIT 1`);
  const donoEncerrado = await amb.id('SELECT criador_id FROM anuncio WHERE id = $1', [encerrado]);

  casos.push(
    { nome: 'cancelar_anuncio', params: [livre, outro], descricao: 'anuncio de outro usuario' },
    { nome: 'cancelar_anuncio', params: [999999, donoLivre], descricao: 'anuncio inexistente' },
    { nome: 'cancelar_anuncio', params: [vendido, donoVendido], descricao: 'anuncio ja vendido' },
    { nome: 'cancelar_anuncio', params: [encerrado, donoEncerrado], descricao: 'anuncio ja encerrado' },
    { nome: 'cancelar_anuncio', params: [reservado, outro === donoReservado ? donoLivre : outro], descricao: 'reservado, outro usuario' },
    { nome: 'cancelar_anuncio', params: [reservado, donoReservado], descricao: 'venda pendente' },
    ...abas(donoReservado, 'depois da recusa'),
    { nome: 'cancelar_anuncio', params: [livre, donoLivre], descricao: 'sucesso' },
    { nome: 'cancelar_anuncio', params: [livre, donoLivre], descricao: 'cancelar de novo' },
    ...abas(donoLivre, 'depois de cancelar'),
  );

  // ---------- avaliar_vendedor
  // Venda concluida ainda sem avaliacao do comprador nem do vendedor.
  const sql = (autor) => `SELECT v.id FROM venda v JOIN anuncio a ON a.id = v.anuncio_id
      WHERE v.status_venda = 'concluida'
        AND NOT EXISTS (SELECT 1 FROM avaliacao_venda av JOIN avaliacao x ON x.id = av.avaliacao_id
                         WHERE av.venda_id = v.id AND x.autor_id = ${autor})
      ORDER BY v.id LIMIT 1 OFFSET $1`;
  const venda1 = await amb.id(sql('v.comprador_id'), [0]);
  const comprador1 = await amb.id('SELECT comprador_id FROM venda WHERE id = $1', [venda1]);
  const vendedor1 = await amb.id('SELECT a.criador_id FROM venda v JOIN anuncio a ON a.id = v.anuncio_id WHERE v.id = $1', [venda1]);
  const venda2 = await amb.id(sql('a.criador_id'), [3]);
  const vendedor2 = await amb.id('SELECT a.criador_id FROM venda v JOIN anuncio a ON a.id = v.anuncio_id WHERE v.id = $1', [venda2]);
  const comprador2 = await amb.id('SELECT comprador_id FROM venda WHERE id = $1', [venda2]);
  const estranho = USUARIOS.find((u) => u !== comprador1 && u !== vendedor1);
  const pendente = await amb.id(`SELECT id FROM venda WHERE status_venda = 'pendente' ORDER BY id LIMIT 1`);
  const compradorPendente = await amb.id('SELECT comprador_id FROM venda WHERE id = $1', [pendente]);
  const cancelada = await amb.id(`SELECT id FROM venda WHERE status_venda = 'cancelada' ORDER BY id LIMIT 1`);
  const compradorCancelada = await amb.id('SELECT comprador_id FROM venda WHERE id = $1', [cancelada]);
  const jaAvaliada = await amb.id(`SELECT av.venda_id FROM avaliacao_venda av ORDER BY av.venda_id LIMIT 1`);
  const autorJaAvaliada = await amb.id(`SELECT x.autor_id FROM avaliacao_venda av JOIN avaliacao x ON x.id = av.avaliacao_id
      WHERE av.venda_id = $1 ORDER BY x.autor_id LIMIT 1`, [jaAvaliada]);

  casos.push(
    { nome: 'avaliar_vendedor', params: [999999, comprador1, 5, null], descricao: 'venda inexistente' },
    { nome: 'avaliar_vendedor', params: [venda1, estranho, 5, null], descricao: 'nao participou' },
    { nome: 'avaliar_vendedor', params: [venda1, estranho, 9, null], descricao: 'nao participou e nota invalida' },
    { nome: 'avaliar_vendedor', params: [venda1, comprador1, 0, null], descricao: 'nota 0' },
    { nome: 'avaliar_vendedor', params: [venda1, comprador1, 6, 'Otimo'], descricao: 'nota 6' },
    { nome: 'avaliar_vendedor', params: [pendente, compradorPendente, 4, null], descricao: 'venda pendente' },
    { nome: 'avaliar_vendedor', params: [pendente, compradorPendente, 7, null], descricao: 'venda pendente e nota invalida' },
    { nome: 'avaliar_vendedor', params: [cancelada, compradorCancelada, 3, null], descricao: 'venda cancelada' },
    { nome: 'avaliar_vendedor', params: [jaAvaliada, autorJaAvaliada, 5, null], descricao: 'ja avaliada antes' },
    { nome: 'avaliar_vendedor', params: [venda1, comprador1, 5, '  Vendedor rapido, recomendo!  '], descricao: 'sucesso do comprador' },
    { nome: 'avaliar_vendedor', params: [venda1, comprador1, 4, 'De novo'], descricao: 'avaliar de novo' },
    { nome: 'avaliar_vendedor', params: [venda1, vendedor1, 3, '   '], descricao: 'vendedor avalia o comprador' },
    { nome: 'avaliar_vendedor', params: [venda1, vendedor1, 3, null], descricao: 'vendedor de novo' },
    { nome: 'avaliar_vendedor', params: [venda2, vendedor2, 1, null], descricao: 'outra venda, vendedor' },
    { nome: 'avaliar_vendedor', params: [venda2, comprador2, 2, null], descricao: 'outra venda, comprador' },
    ...abas(comprador1, 'depois de avaliar'),
    ...abas(vendedor1, 'vendedor depois de avaliar'),
    ...abas(comprador2, 'comprador da outra venda'),
  );

  return casos;
};
