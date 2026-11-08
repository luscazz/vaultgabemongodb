// Teste de equivalencia: cada consulta roda no PostgreSQL do T1 e no
// MongoDB, com os mesmos parametros, e as respostas precisam ser iguais.
// Os casos ficam em tests/casos/ (um arquivo por pagina).
//   node tests/equivalencia.mjs            -> todos os casos
//   node tests/equivalencia.mjs catalogo   -> so os casos de um arquivo
import { abrirAmbiente } from './ambiente.mjs';
import { CONSULTAS } from '../src/consultas/index.js';

const ARQUIVOS = ['comum', 'catalogo', 'detalhe_skin', 'inventario', 'negociacoes', 'perfil', 'analise'];
const so = process.argv[2];

// Valores comparaveis: numeros (texto ou numero) com 6 casas, datas ate o
// minuto (a hora de uma compra nova difere em milissegundos nos dois bancos).
function normalizar(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'number') return Math.round(v * 1e6) / 1e6;
  if (typeof v === 'string') {
    if (/^-?\d+(\.\d+)?$/.test(v) && v.replace(/\D/g, '').length <= 15) return Math.round(Number(v) * 1e6) / 1e6;
    const data = v.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(\.\d+)?)?$/);
    if (data) return `${data[1]} ${data[2]}`;
    return v;
  }
  if (Array.isArray(v)) return v.map(normalizar);
  if (typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, normalizar(v[k])]));
  return v;
}

// Primeira diferenca entre a e b, com o caminho (ex.: [3].menor_preco).
function diferenca(a, b, caminho = '') {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return `${caminho}: lista x ${JSON.stringify(b)?.slice(0, 80)}`;
    if (a.length !== b.length) return `${caminho}: ${a.length} x ${b.length} linhas`;
    for (let i = 0; i < a.length; i++) {
      const d = diferenca(a[i], b[i], `${caminho}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) return `${caminho}.${k}: falta no PostgreSQL`;
      if (!(k in b)) return `${caminho}.${k}: falta no MongoDB`;
      const d = diferenca(a[k], b[k], `${caminho}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return a === b ? null : `${caminho}: ${JSON.stringify(a)} x ${JSON.stringify(b)}`;
}

// Tira os campos de "ignorar" (ex.: valores sorteados) das duas respostas.
const semCampos = (resposta, campos = []) =>
  !campos.length || !resposta.linhas ? resposta
    : { linhas: resposta.linhas.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !campos.includes(k)))) };

const amb = await abrirAmbiente();
let falhas = 0, total = 0;
const usadas = new Set();

for (const arquivo of ARQUIVOS.filter((a) => !so || a === so)) {
  console.log(`--- ${arquivo}`);
  const { default: casos } = await import(`./casos/${arquivo}.mjs`);
  for (const caso of typeof casos === 'function' ? await casos(amb) : casos) {
    total++;
    usadas.add(caso.nome);
    const params = typeof caso.params === 'function' ? await caso.params(amb) : (caso.params ?? []);
    const pg = semCampos(await amb.noPostgres(caso.nome, params), caso.ignorar);
    const mongo = semCampos(await amb.noMongo(caso.nome, params), caso.ignorar);
    // ordemLivre: o SQL nao define a ordem de linhas empatadas; compara sem ordem.
    const ordenar = (r) => (caso.ordemLivre && r.linhas ? { linhas: [...r.linhas].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)) } : r);
    const d = diferenca(ordenar(normalizar(pg)), ordenar(normalizar(mongo)));
    if (d) falhas++;
    const linhas = pg.linhas ? `${pg.linhas.length} linha(s)` : `erro ${pg.erro?.status}`;
    console.log(`${d ? 'FALHOU' : 'OK    '} ${caso.nome}${caso.descricao ? ` (${caso.descricao})` : ''}: ${linhas}${d ? `\n         ${d}` : ''}`);
  }
}

if (!so) {
  const semCaso = [...CONSULTAS.keys()].filter((n) => !usadas.has(n));
  if (semCaso.length) { falhas++; console.log(`FALHOU consultas sem nenhum caso de teste: ${semCaso.join(', ')}`); }
}

await amb.fechar();
console.log(`\nEquivalencia: ${total - falhas} de ${total} casos iguais nos dois bancos.`);
process.exitCode = falhas ? 1 : 0;
