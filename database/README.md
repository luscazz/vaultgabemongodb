# Banco de dados do VaultGabe (MongoDB)

| Arquivo | O que faz |
|---|---|
| `origem_postgresql/` | O banco do T1: os scripts `01` a `04` (tabelas, regras e dados) e as consultas SQL da aplicação. É a fonte da migração e a referência dos testes |
| `colecoes.mjs` | Define as coleções do MongoDB: a validação de cada uma (`$jsonSchema`) e os índices |
| `migrar.mjs` | Migração: monta o banco do T1 em memória, transforma as tabelas em documentos e grava as coleções (`npm run banco`) |
| `conferir.mjs` | Conferência da migração: quantidades, totais em dinheiro e regras do T1 (`npm run conferir`) |
| `buscas_t3/` | As 8 buscas do relatório, em SQL e em MongoDB, e o script que mostra o resultado das duas (`npm run buscas`) |

> **Atenção:** o `npm run banco` apaga e recria todas as coleções do banco de `MONGODB_URI`. As compras, os anúncios e as avaliações feitos no site são perdidos.

A estrutura das coleções e a explicação de cada transformação estão em [`docs/colecoes.md`](../docs/colecoes.md).
