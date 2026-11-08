// Migracao PostgreSQL -> MongoDB.
//
// 1. Monta o banco do T1 em memoria (PGlite) com os scripts de
//    origem_postgresql/ (01 a 04): a migracao parte sempre dos mesmos dados.
// 2. Le as 20 tabelas e transforma em documentos (ver docs/colecoes.md).
// 3. Apaga e recria as colecoes no MongoDB, com validacao e indices.
//
// Uso: npm run banco   (grava no banco de MONGODB_URI, definido no .env)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { MongoClient } from 'mongodb';
import { criarColecoes } from './colecoes.mjs';
import { deSaoPaulo, decimal, desgaste, semAcento } from '../src/consultas/apoio.js';

const ORIGEM = new URL('./origem_postgresql/', import.meta.url);
const SCRIPTS = ['01_tabelas.sql', '02_regras.sql', '03_dados.sql', '04_dados_ampliados.sql'];

// Banco do T1 em memoria. Datas chegam como texto (horario de Sao Paulo).
export async function abrirOrigem(scripts = SCRIPTS) {
  const pg = new PGlite({ parsers: { 1082: (v) => v, 1114: (v) => v, 20: Number } });
  await pg.exec("SET TIME ZONE 'America/Sao_Paulo'");
  for (const arquivo of scripts) await pg.exec(fs.readFileSync(new URL(arquivo, ORIGEM), 'utf8'));
  return pg;
}

const data = (v) => deSaoPaulo(v);

// Le as tabelas e monta os documentos de cada colecao.
export async function montarDocumentos(pg) {
  const t = async (sql) => (await pg.query(sql)).rows;
  const porId = (linhas, chave = 'id') => new Map(linhas.map((l) => [l[chave], l]));

  const categorias = await t('SELECT * FROM categoria_item ORDER BY id');
  const raridades = await t('SELECT * FROM raridade ORDER BY id');
  const colecoes = await t('SELECT * FROM colecao ORDER BY id');
  const catPorId = porId(categorias), rarPorId = porId(raridades), colPorId = porId(colecoes);

  const equipamentos = porId(await t('SELECT * FROM equipamento'), 'item_instancia_id');
  const cosmeticos = porId(await t('SELECT * FROM cosmetico'), 'item_instancia_id');
  const consumiveis = porId(await t('SELECT * FROM consumivel'), 'item_instancia_id');
  const aplicacoes = await t('SELECT * FROM aplicacao_cosmetico ORDER BY cosmetico_id');
  const pagamentos = porId(await t('SELECT * FROM pagamento'), 'venda_id');
  const notas = porId(await t('SELECT * FROM nota_fiscal'), 'venda_id');
  const trocaItens = await t('SELECT * FROM troca_item ORDER BY troca_id, item_instancia_id');
  const avVenda = porId(await t('SELECT * FROM avaliacao_venda'), 'avaliacao_id');
  const avTroca = porId(await t('SELECT * FROM avaliacao_troca'), 'avaliacao_id');

  const docs = {};

  docs.categorias = categorias.map((c) => ({ _id: c.id, nome_categoria: c.nome_categoria }));
  docs.raridades = raridades.map((r) => ({ _id: r.id, nome_raridade: r.nome_raridade, cor_hexadecimal: r.cor_hexadecimal }));
  docs.colecoes = colecoes.map((c) => ({ _id: c.id, nome_colecao: c.nome_colecao, data_lancamento: data(c.data_lancamento) }));

  docs.usuarios = (await t('SELECT * FROM usuario ORDER BY id')).map((u) => ({
    _id: u.id, steam_id: u.steam_id, nome: u.nome, email: u.email, apelido: u.apelido,
    data_cadastro: data(u.data_cadastro), steam_guard_ativo: u.steam_guard_ativo,
  }));

  docs.catalogo = (await t('SELECT * FROM item_catalogo ORDER BY id')).map((m) => {
    const cat = catPorId.get(m.categoria_id), rar = rarPorId.get(m.raridade_id), col = colPorId.get(m.colecao_id);
    return {
      _id: m.id, nome_item: m.nome_item, nome_busca: semAcento(m.nome_item),
      categoria: { id: cat.id, nome: cat.nome_categoria },
      raridade: { id: rar.id, nome: rar.nome_raridade, cor: rar.cor_hexadecimal },
      colecao: col ? { id: col.id, nome: col.nome_colecao, data_lancamento: data(col.data_lancamento) } : null,
      imagem_base: m.imagem_base, float_min: decimal(m.float_min), float_max: decimal(m.float_max), descricao: m.descricao,
    };
  });

  docs.itens = (await t('SELECT * FROM item_instancia ORDER BY id')).map((i) => {
    const doc = {
      _id: i.id, numero_inspecao: i.numero_inspecao, modelo_id: i.item_catalogo_id, proprietario_id: i.proprietario_id,
      tradable_flag: i.tradable_flag, data_obtencao: data(i.data_obtencao), status_item: i.status_item,
    };
    const e = equipamentos.get(i.id), c = cosmeticos.get(i.id), k = consumiveis.get(i.id);
    if (e) {
      doc.tipo = 'equipamento';
      doc.equipamento = {
        float_value: decimal(e.float_value), desgaste: desgaste(e.float_value), paint_seed: e.paint_seed,
        stattrak_flag: e.stattrak_flag, souvenir_flag: e.souvenir_flag,
        cosmeticos_aplicados: aplicacoes.filter((a) => a.equipamento_id === i.id).map((a) => ({
          cosmetico_id: a.cosmetico_id, coord_x: decimal(a.coord_x), coord_y: decimal(a.coord_y),
          rotacao: decimal(a.rotacao), nivel_raspagem: decimal(a.nivel_raspagem),
        })),
      };
    } else if (c) {
      doc.tipo = 'cosmetico';
      doc.cosmetico = { tipo_cosmetico: c.tipo_cosmetico, arte_visual: c.arte_visual };
    } else if (k) {
      doc.tipo = 'consumivel';
      doc.consumivel = { tipo_consumivel: k.tipo_consumivel, lacrado: k.lacrado, cargas_restantes: k.cargas_restantes };
    } else {
      throw new Error(`O item ${i.id} nao esta em nenhum subtipo.`);
    }
    return doc;
  });

  docs.anuncios = (await t('SELECT * FROM anuncio ORDER BY id')).map((a) => ({
    _id: a.id, item_id: a.item_instancia_id, criador_id: a.criador_id, data_publicacao: data(a.data_publicacao),
    preco: decimal(a.preco), data_expiracao: data(a.data_expiracao), status_anuncio: a.status_anuncio,
  }));

  docs.vendas = (await t('SELECT * FROM venda ORDER BY id')).map((v) => {
    const p = pagamentos.get(v.id), n = notas.get(v.id);
    if (!p) throw new Error(`A venda ${v.id} nao tem pagamento.`);
    return {
      _id: v.id, protocolo_venda: v.protocolo_venda, anuncio_id: v.anuncio_id, comprador_id: v.comprador_id,
      data_venda: data(v.data_venda), valor_venda: decimal(v.valor_venda), status_venda: v.status_venda,
      pagamento: {
        metodo_pagamento: p.metodo_pagamento, valor: decimal(p.valor),
        data_pagamento: data(p.data_pagamento), status_pagamento: p.status_pagamento,
      },
      nota_fiscal: n ? { id: n.id, chave: n.chave, data_emissao: data(n.data_emissao), valor_total: decimal(n.valor_total) } : null,
    };
  });

  docs.trocas = (await t('SELECT * FROM troca ORDER BY id')).map((tr) => ({
    _id: tr.id, protocolo_troca: tr.protocolo_troca, proponente_id: tr.proponente_id, destinatario_id: tr.destinatario_id,
    data_proposta: data(tr.data_proposta), data_efetivacao: data(tr.data_efetivacao), status_troca: tr.status_troca,
    laudo_troca: tr.laudo_troca, observacao: tr.observacao,
    itens: trocaItens.filter((x) => x.troca_id === tr.id).map((x) => ({ item_id: x.item_instancia_id, lado_troca: x.lado_troca })),
  }));

  docs.avaliacoes = (await t('SELECT * FROM avaliacao ORDER BY id')).map((a) => {
    const doc = {
      _id: a.id, ticket_avaliacao: a.ticket_avaliacao, autor_id: a.autor_id, avaliado_id: a.avaliado_id,
      data_avaliacao: data(a.data_avaliacao), comentario: a.comentario, nota: a.nota,
    };
    if (avVenda.has(a.id)) doc.venda_id = avVenda.get(a.id).venda_id;
    if (avTroca.has(a.id)) doc.troca_id = avTroca.get(a.id).troca_id;
    return doc;
  });

  docs.aberturas = (await t('SELECT * FROM abertura_recipiente ORDER BY id')).map((a) => ({
    _id: a.id, usuario_id: a.usuario_id, recipiente_id: a.recipiente_id, chave_id: a.chave_id,
    item_resultado_id: a.item_resultado_id, data_abertura: data(a.data_abertura),
  }));

  // Os contadores continuam de onde as sequencias do T1 pararam.
  const [s] = await t(`SELECT (SELECT last_value FROM venda_protocolo_seq)  AS protocolo_venda,
                              (SELECT last_value FROM avaliacao_ticket_seq) AS ticket_avaliacao,
                              (SELECT max(id) FROM anuncio)     AS anuncio,
                              (SELECT max(id) FROM venda)       AS venda,
                              (SELECT max(id) FROM avaliacao)   AS avaliacao,
                              (SELECT max(id) FROM nota_fiscal) AS nota_fiscal`);
  docs.contadores = Object.entries(s).map(([nome, valor]) => ({ _id: nome, valor: Number(valor) }));

  return docs;
}

// Apaga, recria e preenche as colecoes no banco db (MongoDB).
export async function migrar(db, pg) {
  const origem = pg ?? (await abrirOrigem());
  const docs = await montarDocumentos(origem);
  await criarColecoes(db);
  for (const [colecao, lista] of Object.entries(docs)) {
    if (lista.length) await db.collection(colecao).insertMany(lista, { ordered: true });
  }
  if (!pg) await origem.close();
  return Object.fromEntries(Object.entries(docs).map(([c, l]) => [c, l.length]));
}

// Execucao direta (npm run banco).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Defina MONGODB_URI no .env.');
    process.exit(1);
  }
  const cliente = new MongoClient(uri);
  await cliente.connect();
  const db = cliente.db(process.env.MONGODB_DB || 'vaultgabe');
  console.log(`Migrando para o banco "${db.databaseName}"...`);
  const contagens = await migrar(db);
  for (const [colecao, n] of Object.entries(contagens)) console.log(`  ${colecao.padEnd(12)} ${n} documentos`);
  await cliente.close();
  console.log('Migração concluída. Para conferir: npm run conferir');
}
