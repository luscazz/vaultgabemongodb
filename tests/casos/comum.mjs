// Casos de teste das consultas comuns.
export default [
  { nome: 'listar_usuarios' },
  { nome: 'expirar_anuncios', descricao: 'nenhum anuncio vencido' },
  // A versao e a hora mudam de um banco para o outro; o fuso precisa ser o mesmo.
  { nome: 'saude_banco', ignorar: ['versao', 'agora'] },
];
