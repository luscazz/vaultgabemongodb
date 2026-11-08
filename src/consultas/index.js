// Junta as consultas de cada pagina num so mapa: nome -> funcao.
// Cada arquivo exporta { nome: async (db, parametros, { cliente }) => linhas },
// com os mesmos nomes e parametros das consultas SQL do T1.
import comum from './comum.js';
import catalogo from './catalogo.js';
import detalheSkin from './detalhe_skin.js';
import inventario from './inventario.js';
import negociacoes from './negociacoes.js';
import perfil from './perfil.js';
import analise from './analise.js';

export const CONSULTAS = new Map();

for (const [arquivo, consultas] of Object.entries({ comum, catalogo, detalheSkin, inventario, negociacoes, perfil, analise })) {
  for (const [nome, funcao] of Object.entries(consultas)) {
    if (CONSULTAS.has(nome)) throw new Error(`Consulta duplicada: ${nome} (${arquivo})`);
    CONSULTAS.set(nome, funcao);
  }
}
