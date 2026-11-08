# Coleções do banco — VaultGabe T2

O banco do VaultGabe passou do PostgreSQL (Neon) para o MongoDB (Atlas). As 20 tabelas do BD I viraram **11 coleções** e uma coleção técnica de contadores. As entidades e os relacionamentos do modelo entidade-relacionamento continuam os mesmos, mas organizados como documentos: o que é lido e gravado junto fica no mesmo documento.

A estrutura de cada coleção (campos obrigatórios, tipos e valores permitidos) e os índices estão em [`database/colecoes.mjs`](../database/colecoes.mjs).

---

## 1. Das tabelas para as coleções

| Coleção | Tabelas do BD I | O que mudou |
|---|---|---|
| `categorias` | `categoria_item` | Nada |
| `raridades` | `raridade` | Nada |
| `colecoes` | `colecao` | Nada |
| `usuarios` | `usuario` | Nada |
| `catalogo` | `item_catalogo` | Cada modelo guarda uma cópia da sua categoria, raridade e coleção, lidas sempre junto com ele; novo campo `nome_busca` (nome em minúsculas e sem acento, usado na busca) |
| `itens` | `item_instancia`, `equipamento`, `cosmetico`, `consumivel`, `aplicacao_cosmetico` | Um documento por exemplar. O subtipo vira um subdocumento (`equipamento`, `cosmetico` ou `consumivel`), e os cosméticos aplicados ficam numa lista dentro da arma; `item_catalogo_id` passa a `modelo_id`, e a arma guarda o `desgaste` calculado a partir do float |
| `anuncios` | `anuncio` | `item_instancia_id` passa a se chamar `item_id` |
| `vendas` | `venda`, `pagamento`, `nota_fiscal` | O pagamento e a nota fiscal ficam dentro da venda (são 1 para 1 e nascem juntos) |
| `trocas` | `troca`, `troca_item` | Os itens oferecidos e solicitados ficam numa lista dentro da troca |
| `avaliacoes` | `avaliacao`, `avaliacao_venda`, `avaliacao_troca` | Um documento por avaliação, com `venda_id` ou `troca_id` |
| `aberturas` | `abertura_recipiente` | Nada |
| `contadores` | sequências do PostgreSQL | Último número usado nos ids criados pelo site (anúncio, venda, avaliação e nota fiscal), no protocolo (`VND-AAAA-NNNN`) e no ticket (`TKT-AAAA-NNNN`) |

**Ids:** os documentos mantêm os ids inteiros do PostgreSQL em `_id`, então os endereços do site (`/skin/12`, `/usuario/4`) continuam os mesmos. Os novos vêm de `contadores`.

**Tipos:** valores em dinheiro e floats são `Decimal128` (decimal exato, como o `NUMERIC`); datas são `Date`, guardadas em UTC e mostradas no horário de São Paulo.

---

## 2. Exemplos de documentos

Documentos reais, como aparecem no MongoDB (`mongosh`). As datas ficam em UTC; o site as mostra no horário de São Paulo. O link da imagem e a descrição aparecem encurtados.

**`catalogo`**
```js
{
  _id: 1,
  nome_item: 'AK-47 | Redline',
  nome_busca: 'ak-47 | redline',
  categoria: { id: 1, nome: 'Rifle' },
  raridade: { id: 5, nome: 'Classified', cor: '#d32ce6' },
  colecao: {
    id: 15,
    nome: 'The Phoenix Collection',
    data_lancamento: ISODate('2014-02-20T03:00:00.000Z')
  },
  imagem_base: 'https://community.akamai.steamstatic.com/economy/image/i0...',
  float_min: Decimal128('0.10000000'),
  float_max: Decimal128('0.70000000'),
  descricao: 'Rifle de assalto com acabamento vermelho sobre fibra de c...'
}
```

**`itens`** (uma arma com 3 adesivos aplicados)
```js
{
  _id: 1,
  numero_inspecao: 'INS-EQ-0001',
  modelo_id: 1,
  proprietario_id: 9,
  tradable_flag: true,
  data_obtencao: ISODate('2024-02-10T03:00:00.000Z'),
  status_item: 'disponivel',
  tipo: 'equipamento',
  equipamento: {
    float_value: Decimal128('0.15230000'),
    desgaste: 'FT',
    paint_seed: 421,
    stattrak_flag: true,
    souvenir_flag: false,
    cosmeticos_aplicados: [
      {
        cosmetico_id: 30,
        coord_x: Decimal128('12.500'),
        coord_y: Decimal128('4.200'),
        rotacao: Decimal128('0.000'),
        nivel_raspagem: Decimal128('0.00')
      },
      {
        cosmetico_id: 31,
        coord_x: Decimal128('30.100'),
        coord_y: Decimal128('10.750'),
        rotacao: Decimal128('15.500'),
        nivel_raspagem: Decimal128('12.50')
      },
      {
        cosmetico_id: 32,
        coord_x: Decimal128('48.000'),
        coord_y: Decimal128('22.300'),
        rotacao: Decimal128('-10.000'),
        nivel_raspagem: Decimal128('45.75')
      }
    ]
  }
}
```

**`vendas`**
```js
{
  _id: 1,
  protocolo_venda: 'VND-2026-0001',
  anuncio_id: 1,
  comprador_id: 9,
  data_venda: ISODate('2026-01-06T14:00:00.000Z'),
  valor_venda: Decimal128('850.00'),
  status_venda: 'concluida',
  pagamento: {
    metodo_pagamento: 'pix',
    valor: Decimal128('850.00'),
    data_pagamento: ISODate('2026-01-06T14:05:00.000Z'),
    status_pagamento: 'aprovado'
  },
  nota_fiscal: {
    id: 1,
    chave: '35260114200166000187550010000000011000000013',
    data_emissao: ISODate('2026-01-06T14:10:00.000Z'),
    valor_total: Decimal128('850.00')
  }
}
```

O relatório de entrega traz um exemplo de cada uma das coleções.

---

## 3. Regras de negócio

No T1, as regras ficavam no próprio PostgreSQL (triggers e funções de `02_regras.sql`). O MongoDB não tem triggers do mesmo jeito, então as regras usadas pelo site foram para um destes lugares:

| Regra | Onde fica no T2 |
|---|---|
| Valores permitidos (status, nota de 1 a 5, preços maiores que zero, float de 0 a 1, cor `#RRGGBB`, e-mail, no máximo 6 cosméticos por arma, validade depois da publicação, ninguém avalia a si mesmo...) | Validação de cada coleção (`$jsonSchema` e regras entre campos) |
| Valores únicos (Steam ID, e-mail, número de inspeção, protocolo, chave da nota fiscal) | Índices únicos |
| No máximo um anúncio aberto por item | Índice único parcial (só anúncios `pendente` ou `ativo`) |
| Uma avaliação por autor em cada venda | Índice único parcial |
| Só anunciar item próprio, disponível e negociável | Função de publicar anúncio (`src/consultas/inventario.js`) |
| Compra: anúncio ativo e não vencido, comprador diferente do vendedor, item passa ao comprador com os cosméticos aplicados | Função de compra, numa **transação** (`src/consultas/detalhe_skin.js`) |
| Cancelar só o próprio anúncio aberto, sem venda pendente | Função de cancelar (`src/consultas/negociacoes.js`) |
| Avaliar só uma venda concluída da qual participou | Função de avaliar, numa transação (`src/consultas/negociacoes.js`) |
| Anúncios vencidos passam a `expirado` | Função de expirar (`src/consultas/comum.js`) |
| Regras de operações que o site não faz (aplicar cosmético, abrir caixa, trocas, float dentro da faixa do modelo) | Conferidas nos dados migrados pelo `npm run conferir` |

As mensagens de erro para o usuário são as mesmas do T1.

---

## 4. Consultas

As 34 consultas SQL do T1 viraram funções em `src/consultas/`, com os mesmos nomes, um arquivo por página. As junções (`JOIN`) viraram `$lookup`, os agrupamentos (`GROUP BY`) viraram `$group`, e as visões do T1 (`vw_ofertas_ativas`, `vw_vendas_concluidas`, `vw_reputacao`) viraram etapas reutilizáveis em [`src/consultas/visoes.js`](../src/consultas/visoes.js).

O teste de equivalência (`npm test`) roda cada consulta no PostgreSQL do T1 e no MongoDB, com os mesmos parâmetros, e confere que as respostas são iguais.
