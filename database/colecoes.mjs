// Colecoes do banco MongoDB: a validacao de cada uma ($jsonSchema, no lugar
// dos CHECK e NOT NULL do PostgreSQL) e os indices (no lugar das chaves
// UNIQUE e dos indices do T1).

const texto = { bsonType: 'string' };
const textoOuNulo = { bsonType: ['string', 'null'] };
const inteiro = { bsonType: 'int' };
const inteiroOuNulo = { bsonType: ['int', 'null'] };
const data = { bsonType: 'date' };
const dataOuNula = { bsonType: ['date', 'null'] };
const decimal = { bsonType: 'decimal' };
const decimalOuNulo = { bsonType: ['decimal', 'null'] };
const positivo = { bsonType: 'decimal', minimum: 0, exclusiveMinimum: true };
const faixa = (minimo, maximo, nulo = false) => ({ bsonType: nulo ? ['decimal', 'null'] : 'decimal', minimum: minimo, maximum: maximo });
const booleano = { bsonType: 'bool' };
const umDe = (...valores) => ({ enum: valores });

const objeto = (obrigatorios, propriedades) => ({
  bsonType: 'object', required: obrigatorios, properties: propriedades,
});

export const COLECOES = {
  categorias: {
    esquema: objeto(['_id', 'nome_categoria'], { _id: inteiro, nome_categoria: texto }),
    indices: [[{ nome_categoria: 1 }, { unique: true }]],
  },
  raridades: {
    esquema: objeto(['_id', 'nome_raridade', 'cor_hexadecimal'], {
      _id: inteiro, nome_raridade: texto,
      cor_hexadecimal: { bsonType: 'string', pattern: '^#[0-9A-Fa-f]{6}$' },
    }),
    indices: [[{ nome_raridade: 1 }, { unique: true }]],
  },
  colecoes: {
    esquema: objeto(['_id', 'nome_colecao'], { _id: inteiro, nome_colecao: texto, data_lancamento: dataOuNula }),
    indices: [[{ nome_colecao: 1 }, { unique: true }]],
  },
  usuarios: {
    esquema: objeto(['_id', 'steam_id', 'nome', 'email', 'data_cadastro', 'steam_guard_ativo'], {
      _id: inteiro, steam_id: texto, nome: texto,
      email: { bsonType: 'string', pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' },
      apelido: textoOuNulo, data_cadastro: data, steam_guard_ativo: booleano,
    }),
    indices: [[{ steam_id: 1 }, { unique: true }], [{ email: 1 }, { unique: true }]],
  },
  // Modelo de item, com uma copia da categoria, da raridade e da colecao
  // (lidas sempre junto com o modelo).
  catalogo: {
    esquema: objeto(['_id', 'nome_item', 'nome_busca', 'categoria', 'raridade'], {
      _id: inteiro, nome_item: texto, nome_busca: texto,
      categoria: objeto(['id', 'nome'], { id: inteiro, nome: texto }),
      raridade: objeto(['id', 'nome', 'cor'], { id: inteiro, nome: texto, cor: texto }),
      colecao: { bsonType: ['object', 'null'], properties: { id: inteiro, nome: texto, data_lancamento: dataOuNula } },
      imagem_base: textoOuNulo, float_min: faixa(0, 1, true), float_max: faixa(0, 1, true), descricao: textoOuNulo,
    }),
    indices: [[{ nome_item: 1 }, { unique: true }], [{ 'categoria.id': 1 }], [{ 'raridade.id': 1 }]],
  },
  // Exemplar de um modelo. O subtipo (equipamento, cosmetico ou consumivel)
  // fica dentro do documento; os cosmeticos aplicados ficam dentro da arma.
  itens: {
    esquema: objeto(['_id', 'numero_inspecao', 'modelo_id', 'proprietario_id', 'tradable_flag', 'status_item', 'tipo'], {
      _id: inteiro, numero_inspecao: texto, modelo_id: inteiro, proprietario_id: inteiro,
      tradable_flag: booleano, data_obtencao: dataOuNula,
      status_item: umDe('disponivel', 'bloqueado', 'consumido'),
      tipo: umDe('equipamento', 'cosmetico', 'consumivel'),
      equipamento: objeto(['float_value', 'desgaste', 'stattrak_flag', 'souvenir_flag', 'cosmeticos_aplicados'], {
        float_value: faixa(0, 1), desgaste: umDe('FN', 'MW', 'FT', 'WW', 'BS'),
        paint_seed: { bsonType: ['int', 'null'], minimum: 0, maximum: 1000 },
        stattrak_flag: booleano, souvenir_flag: booleano,
        cosmeticos_aplicados: {
          bsonType: 'array', maxItems: 6,
          items: objeto(['cosmetico_id', 'coord_x', 'coord_y', 'rotacao'], {
            cosmetico_id: inteiro, coord_x: decimal, coord_y: decimal, rotacao: faixa(-360, 360), nivel_raspagem: faixa(0, 100, true),
          }),
        },
      }),
      cosmetico: objeto(['tipo_cosmetico'], { tipo_cosmetico: umDe('adesivo', 'chaveiro'), arte_visual: textoOuNulo }),
      consumivel: objeto(['tipo_consumivel', 'lacrado', 'cargas_restantes'], {
        tipo_consumivel: umDe('caixa', 'capsula', 'chave', 'grafite'), lacrado: booleano,
        cargas_restantes: { bsonType: 'int', minimum: 0 },
      }),
    }),
    // O tipo precisa bater com o subdocumento presente (exatamente um subtipo).
    regra: { $or: ['equipamento', 'cosmetico', 'consumivel'].map((t) => ({
      $and: [{ $eq: ['$tipo', t] }, ...['equipamento', 'cosmetico', 'consumivel'].map((s) =>
        (s === t ? { $eq: [{ $type: `$${s}` }, 'object'] } : { $eq: [{ $type: `$${s}` }, 'missing'] }))],
    })) },
    indices: [
      [{ numero_inspecao: 1 }, { unique: true }], [{ proprietario_id: 1 }], [{ modelo_id: 1 }],
      // Um cosmetico fica aplicado em no maximo uma arma.
      [{ 'equipamento.cosmeticos_aplicados.cosmetico_id': 1 }, {
        unique: true, partialFilterExpression: { 'equipamento.cosmeticos_aplicados.cosmetico_id': { $exists: true } },
      }],
    ],
  },
  anuncios: {
    esquema: objeto(['_id', 'item_id', 'criador_id', 'data_publicacao', 'preco', 'data_expiracao', 'status_anuncio'], {
      _id: inteiro, item_id: inteiro, criador_id: inteiro, data_publicacao: data,
      preco: positivo, data_expiracao: data,
      status_anuncio: umDe('pendente', 'ativo', 'vendido', 'expirado', 'cancelado'),
    }),
    regra: { $gt: ['$data_expiracao', '$data_publicacao'] },
    indices: [
      [{ item_id: 1, criador_id: 1, data_publicacao: 1 }, { unique: true }],
      // No maximo um anuncio aberto por item (anuncio_aberto_por_item_uk no T1).
      [{ item_id: 1 }, { unique: true, name: 'anuncio_aberto_por_item', partialFilterExpression: { status_anuncio: { $in: ['pendente', 'ativo'] } } }],
      [{ criador_id: 1 }], [{ status_anuncio: 1, data_expiracao: 1 }],
    ],
  },
  // Venda com o pagamento e a nota fiscal dentro (nascem juntos).
  vendas: {
    esquema: objeto(['_id', 'protocolo_venda', 'anuncio_id', 'comprador_id', 'data_venda', 'valor_venda', 'status_venda', 'pagamento'], {
      _id: inteiro, protocolo_venda: texto, anuncio_id: inteiro, comprador_id: inteiro,
      data_venda: data, valor_venda: positivo, status_venda: umDe('pendente', 'concluida', 'cancelada'),
      pagamento: objeto(['metodo_pagamento', 'valor', 'status_pagamento'], {
        metodo_pagamento: umDe('pix', 'cartao_credito', 'cartao_debito', 'boleto', 'saldo_steam'),
        valor: positivo, data_pagamento: dataOuNula, status_pagamento: umDe('pendente', 'aprovado', 'recusado'),
      }),
      nota_fiscal: {
        bsonType: ['object', 'null'], required: ['id', 'chave', 'data_emissao', 'valor_total'],
        properties: { id: inteiro, chave: { bsonType: 'string', pattern: '^[0-9]{44}$' }, data_emissao: data, valor_total: positivo },
      },
    }),
    indices: [
      [{ protocolo_venda: 1 }, { unique: true }], [{ anuncio_id: 1 }, { unique: true }],
      [{ 'nota_fiscal.chave': 1 }, { unique: true, partialFilterExpression: { 'nota_fiscal.chave': { $exists: true } } }],
      [{ 'nota_fiscal.id': 1 }, { unique: true, partialFilterExpression: { 'nota_fiscal.id': { $exists: true } } }],
      [{ comprador_id: 1 }], [{ data_venda: 1 }],
    ],
  },
  // Troca com a lista de itens oferecidos e solicitados dentro.
  trocas: {
    esquema: objeto(['_id', 'protocolo_troca', 'proponente_id', 'destinatario_id', 'data_proposta', 'status_troca', 'itens'], {
      _id: inteiro, protocolo_troca: texto, proponente_id: inteiro, destinatario_id: inteiro,
      data_proposta: data, data_efetivacao: dataOuNula,
      status_troca: umDe('pendente', 'aceita', 'recusada', 'cancelada', 'concluida'),
      laudo_troca: textoOuNulo, observacao: textoOuNulo,
      itens: {
        bsonType: 'array', minItems: 2,
        items: objeto(['item_id', 'lado_troca'], { item_id: inteiro, lado_troca: umDe('oferecido', 'solicitado') }),
      },
    }),
    regra: { $ne: ['$proponente_id', '$destinatario_id'] },
    indices: [[{ protocolo_troca: 1 }, { unique: true }], [{ proponente_id: 1 }], [{ destinatario_id: 1 }]],
  },
  // Avaliacao de uma venda (venda_id) ou de uma troca (troca_id).
  avaliacoes: {
    esquema: objeto(['_id', 'ticket_avaliacao', 'autor_id', 'avaliado_id', 'data_avaliacao', 'nota'], {
      _id: inteiro, ticket_avaliacao: texto, autor_id: inteiro, avaliado_id: inteiro,
      data_avaliacao: data, comentario: textoOuNulo,
      nota: { bsonType: 'int', minimum: 1, maximum: 5 },
      venda_id: inteiro, troca_id: inteiro,
    }),
    regra: { $ne: ['$autor_id', '$avaliado_id'] },
    indices: [
      [{ ticket_avaliacao: 1 }, { unique: true }], [{ avaliado_id: 1 }],
      // Uma avaliacao por autor em cada venda.
      [{ venda_id: 1, autor_id: 1 }, { unique: true, partialFilterExpression: { venda_id: { $exists: true } } }],
      [{ troca_id: 1, autor_id: 1 }, { unique: true, partialFilterExpression: { troca_id: { $exists: true } } }],
    ],
  },
  aberturas: {
    esquema: objeto(['_id', 'usuario_id', 'recipiente_id', 'item_resultado_id', 'data_abertura'], {
      _id: inteiro, usuario_id: inteiro, recipiente_id: inteiro, chave_id: inteiroOuNulo,
      item_resultado_id: inteiro, data_abertura: data,
    }),
    indices: [
      [{ recipiente_id: 1 }, { unique: true }], [{ item_resultado_id: 1 }, { unique: true }],
      [{ chave_id: 1 }, { unique: true, partialFilterExpression: { chave_id: { $type: 'int' } } }],
    ],
  },
  // Colecao tecnica: ultimo numero usado nos ids criados pelo site (anuncio,
// venda, avaliacao e nota fiscal), no protocolo e no ticket.
  contadores: {
    esquema: objeto(['_id', 'valor'], { _id: texto, valor: inteiro }),
    indices: [],
  },
};

// Apaga e recria todas as colecoes, com validacao e indices.
export async function criarColecoes(db) {
  for (const [nome, { esquema, regra, indices }] of Object.entries(COLECOES)) {
    await db.collection(nome).drop().catch(() => {});
    const validator = regra ? { $and: [{ $jsonSchema: esquema }, { $expr: regra }] } : { $jsonSchema: esquema };
    await db.createCollection(nome, { validator, validationAction: 'error' });
    for (const [chave, opcoes = {}] of indices) await db.collection(nome).createIndex(chave, opcoes);
  }
}
