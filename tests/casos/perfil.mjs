// Casos de teste das consultas da pagina perfil: os 12 usuarios e um id
// que nao existe (resposta vazia; a rota responde 404).
const CONSULTAS = ['perfil_usuario', 'anuncios_ativos_do_usuario', 'avaliacoes_recebidas', 'trocas_do_usuario'];

export default async (amb) => {
  const usuarios = (await amb.pg.query('SELECT id FROM usuario ORDER BY id')).rows.map((u) => u.id);
  const casos = [];
  for (const nome of CONSULTAS) {
    for (const id of usuarios) casos.push({ nome, params: [id], descricao: `usuario ${id}` });
    casos.push({ nome, params: [9999], descricao: 'usuario inexistente' });
    casos.push({ nome, params: [0], descricao: 'id zero' });
  }
  return casos;
};
