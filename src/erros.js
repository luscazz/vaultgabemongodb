// Tratamento de erros da API: transforma erros em respostas JSON com
// mensagens que podem ser mostradas ao usuario.

// Erro com status HTTP e mensagem pronta para o usuario. As regras de
// negocio (src/consultas) recusam operacoes com ErroApi(422, mensagem).
export class ErroApi extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

// Indices unicos que o usuario pode esbarrar (database/colecoes.mjs).
const MENSAGEM_POR_INDICE = {
  anuncio_aberto_por_item: 'Este item já tem um anúncio aberto.',
};

// Falhas de rede ou do servidor do banco: o problema nao e do pedido.
function bancoIndisponivel(err) {
  return /^Mongo(ServerSelection|Network|NetworkTimeout|TopologyClosed)Error$/.test(err.name ?? '')
    || ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'ETIMEOUT', 'ESERVFAIL', 'EAI_AGAIN'].includes(err.code);
}

// Middleware final do Express: toda falha de rota da API termina aqui.
export function tratarErros(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof ErroApi) {
    return res.status(err.status).json({ erro: err.message });
  }

  // Corpo do pedido que o express.json() recusou: JSON malformado (400) ou
  // grande demais (413). O problema e do pedido, nao do servidor.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ erro: 'O corpo do pedido não é um JSON válido.' });
  }
  if (err.status >= 400 && err.status < 500 && err.expose) {
    return res.status(err.status).json({ erro: 'Pedido inválido.' });
  }

  // 11000: indice unico (o dado ja existe). 121: documento recusado pela
  // validacao da colecao ($jsonSchema).
  if (err.code === 11000) {
    const indice = Object.keys(MENSAGEM_POR_INDICE).find((nome) => (err.message ?? '').includes(nome));
    return res.status(409).json({ erro: MENSAGEM_POR_INDICE[indice] ?? 'Este registro já existe.' });
  }
  if (err.code === 121) {
    return res.status(400).json({ erro: 'Os dados enviados são inválidos.' });
  }

  if (bancoIndisponivel(err)) {
    console.error('Banco indisponivel:', err.name, err.message);
    return res.status(503).json({
      erro: 'Não foi possível falar com o banco de dados. Tente de novo em instantes.',
    });
  }

  // Erro inesperado: registra no console e nao expoe detalhes ao usuario.
  console.error(err);
  res.status(500).json({ erro: 'Erro interno do servidor.' });
}
