<p align="center"><img src="public/img/logo-vaultgabe.webp" width="180" alt="Logo do VaultGabe"></p>

# VaultGabe — versão MongoDB

Marketplace de skins de Counter-Strike 2: busca no catálogo com filtros combinados, inventário de cada usuário, publicação e cancelamento de anúncios, compra com pagamento simulado e avaliação do vendedor.

**Aplicação no ar:** https://vaultgabemongodb.onrender.com (no plano gratuito do Render, o primeiro acesso depois de um tempo sem uso pode levar cerca de 1 minuto)

Projeto da disciplina **Banco de Dados II, Parte 2**: a aplicação da Parte 1 (PostgreSQL) com o banco migrado para o **MongoDB**. As telas e as funcionalidades são as mesmas; mudou a forma de guardar e consultar os dados. As 20 tabelas do BD I viraram 11 coleções, descritas em [`docs/colecoes.md`](docs/colecoes.md). O relatório da migração está em [`docs/relatorio_t2.pdf`](docs/relatorio_t2.pdf).

**Autores:** Lucas Ienne, Lucas Silveira, Vinicius de Paula e Gabriel Trevisoli.

## Créditos

Imagens e nomes dos itens © Valve Corporation. Os links das imagens oficiais e os dados dos itens vêm do [CSGO-API](https://github.com/ByMykel/CSGO-API) (projeto não oficial). O VaultGabe é um projeto acadêmico, sem fins comerciais e sem vínculo com a Valve.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Banco de dados | MongoDB, hospedado no [MongoDB Atlas](https://www.mongodb.com/atlas) |
| Backend | Node.js + Express, com o driver oficial `mongodb` |
| Frontend | HTML, CSS e JavaScript |
| Hospedagem | [Render](https://render.com) |

## Páginas

| Página | Endereço | Funcionalidades |
|---|---|---|
| Catálogo | `/` | Buscar skins com filtros combinados (categoria, raridade, coleção, preço, desgaste, StatTrak, adesivos) |
| Detalhe da skin | `/skin/:id` | Comparar ofertas, ver o gráfico e o histórico de preços e **comprar** (pagamento simulado) |
| Inventário | `/inventario` | Ver os itens do usuário e **anunciar**, com análise de preço |
| Negociações | `/negociacoes` | Acompanhar e **cancelar** anúncios; ver vendas e compras e **avaliar o vendedor** |
| Análise de mercado *(extra)* | `/analise` | Indicadores, gráficos e rankings por período e categoria |
| Perfil do usuário | `/usuario/:id` | Reputação, avaliações recebidas, anúncios ativos e trocas |

Não há login: o seletor **"Entrar como"**, no topo, escolhe o usuário de demonstração (padrão: `isizinha`). Usuários, preços, vendas e avaliações são dados simulados para demonstração.

## Estrutura do projeto

```
vaultgabemongodb/
├── database/
│   ├── origem_postgresql/  Banco do T1: scripts SQL (01 a 04) e as consultas SQL, fonte da migração
│   ├── colecoes.mjs        Coleções do MongoDB: validação e índices
│   ├── migrar.mjs          Migração PostgreSQL -> MongoDB (npm run banco)
│   ├── conferir.mjs        Confere se tudo foi migrado (npm run conferir)
│   └── buscas_t3/          As 8 buscas do relatório, em SQL e em MongoDB (npm run buscas)
├── docs/
│   ├── colecoes.md         Das tabelas para as coleções, exemplos e regras de negócio
│   └── relatorio_t2.pdf    Relatório da migração
├── src/                    Servidor Node.js (Express)
│   ├── banco.js            Conexão com o MongoDB e execução das consultas pelo nome
│   ├── consultas/          As consultas da aplicação em MongoDB, um arquivo por página
│   ├── rotas/              Rotas da API e das páginas (iguais às do T1)
│   ├── erros.js            Transforma erros em mensagens para o usuário
│   └── parametros.js       Lê e valida os parâmetros que chegam do navegador
├── public/  views/         Telas (iguais às do T1)
├── tests/                  Testes (npm test)
├── .env.example            Modelo das variáveis de ambiente
└── render.yaml             Configuração da hospedagem no Render
```

## Como rodar no computador

Requisitos: **Node.js 22.9 ou mais novo** e um banco MongoDB com suporte a transações (replica set), por exemplo um cluster gratuito do Atlas.

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie `.env.example` para um arquivo chamado `.env` e preencha `MONGODB_URI` com a connection string do MongoDB.
3. Migre os dados do T1 para o MongoDB e confira:
   ```bash
   npm run banco
   ```
   ```bash
   npm run conferir
   ```
4. Inicie o servidor:
   ```bash
   npm run dev
   ```
   e acesse **http://localhost:3000**.

## Migração

O `npm run banco` monta o banco do T1 em memória com os scripts de `database/origem_postgresql/`, lê as 20 tabelas, transforma as linhas em documentos e grava as coleções no MongoDB, já com a validação e os índices. O `npm run conferir` compara a quantidade de linhas de cada tabela com os documentos, os totais em dinheiro e 12 regras do T1 nos documentos.

## Testes

O comando `npm test` cria os dois bancos em memória (o PostgreSQL do T1 e o MongoDB), sem internet e sem usar nenhum banco real, e confere:

| Teste | O que confere |
|---|---|
| Migração | Todas as linhas viraram documentos, os totais batem e as regras do T1 continuam valendo |
| Equivalência | Cada uma das 34 consultas da aplicação dá o mesmo resultado nos dois bancos (mais de 1.300 casos, inclusive compras, anúncios, cancelamentos, avaliações e as operações recusadas) |
| API | Os mesmos testes da API do T1, agora com o MongoDB |
| Buscas | As 8 buscas do relatório dão o mesmo resultado em SQL e em MongoDB |
