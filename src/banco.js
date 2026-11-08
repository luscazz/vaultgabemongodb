// Conexao com o MongoDB (Atlas) e execucao das consultas pelo nome.
// As rotas chamam consultar('nome', [parametros]) como no T1; cada nome e
// uma funcao de src/consultas/ que devolve as linhas no mesmo formato.
import { MongoClient } from 'mongodb';
import { CONSULTAS } from './consultas/index.js';
import { limpar } from './consultas/apoio.js';
import { ErroApi } from './erros.js';

let cliente = null;
let banco = null;
let conectando = null;

// So guarda a conexao depois que ela funciona: se o banco estiver fora do
// ar, o proximo pedido tenta conectar de novo.
async function conectar() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new ErroApi(503, 'Banco de dados não configurado: defina MONGODB_URI no .env.');
  const novo = new MongoClient(uri, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 15_000, // o Atlas pode levar alguns segundos para responder
  });
  try {
    await novo.connect();
  } catch (err) {
    await novo.close().catch(() => {});
    throw err;
  }
  cliente = novo;
  banco = novo.db(process.env.MONGODB_DB || 'vaultgabe');
}

// Usado pelos testes: liga a aplicacao a um banco ja aberto.
export function usarBanco(novoCliente, novoBanco) {
  cliente = novoCliente;
  banco = novoBanco;
}

// Executa uma consulta de src/consultas pelo nome e devolve as linhas.
// Decimais e datas saem como texto (horario de Sao Paulo), como no T1.
export async function consultar(nome, parametros = []) {
  const consulta = CONSULTAS.get(nome);
  if (!consulta) throw new Error(`Consulta inexistente: ${nome}`);
  if (!banco) {
    // Pedidos que chegam juntos esperam a mesma tentativa de conexao.
    conectando ??= conectar().finally(() => { conectando = null; });
    await conectando;
  }
  return limpar(await consulta(banco, parametros, { cliente }));
}

// Encerra os anuncios que ja venceram antes de listar ofertas. Roda no
// maximo uma vez por minuto, para nao repetir a atualizacao a cada pagina.
let ultimaExpiracao = 0;

export async function expirarAnunciosVencidos() {
  if (Date.now() - ultimaExpiracao < 60_000) return;
  await consultar('expirar_anuncios');
  ultimaExpiracao = Date.now();
}

// Usada por /api/saude: confirma que o banco responde.
export async function verificarConexao() {
  const inicio = Date.now();
  const [estado] = await consultar('saude_banco');
  return { ...estado, latencia_ms: Date.now() - inicio };
}

export const totalConsultas = () => CONSULTAS.size;
