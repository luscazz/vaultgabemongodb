// Consultas comuns a todas as paginas (antes em comum.sql).
import { FUSO, textoDataHora } from './apoio.js';

export default {
  // Seletor "Entrar como" (topo de todas as paginas).
  listar_usuarios: (db) =>
    db.collection('usuarios').aggregate([
      { $project: { _id: 0, id: '$_id', apelido: 1, nome: 1, ordem: { $toLower: '$apelido' } } },
      { $sort: { ordem: 1 } },
      { $unset: 'ordem' },
    ]).toArray(),

  // GET /api/saude: confirma que o banco responde e mostra o fuso usado.
  saude_banco: async (db) => {
    const info = await db.admin().command({ buildInfo: 1 });
    return [{ versao: info.version, fuso: FUSO, agora: textoDataHora(new Date()) }];
  },

  // Antes de listar ofertas: encerra os anuncios abertos ja vencidos, menos
  // os que tem venda pendente (fn_expirar_anuncios no T1).
  expirar_anuncios: async (db) => {
    const agora = new Date();
    const abertoVencido = { status_anuncio: { $in: ['pendente', 'ativo'] }, data_expiracao: { $lte: agora } };
    const vencidos = await db.collection('anuncios').find(abertoVencido, { projection: { _id: 1 } }).toArray();
    if (!vencidos.length) return [{ expirados: 0 }];
    const reservados = await db.collection('vendas')
      .distinct('anuncio_id', { anuncio_id: { $in: vencidos.map((a) => a._id) }, status_venda: 'pendente' });
    // As condicoes se repetem no update: um anuncio vendido ou cancelado
    // nesse meio tempo nao vira "expirado".
    const r = await db.collection('anuncios').updateMany(
      { _id: { $in: vencidos.map((a) => a._id).filter((id) => !reservados.includes(id)) }, ...abertoVencido },
      { $set: { status_anuncio: 'expirado' } },
    );
    return [{ expirados: r.modifiedCount }];
  },
};
