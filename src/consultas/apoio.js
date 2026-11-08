// Funcoes de apoio usadas pelas consultas e pela migracao: datas no fuso de
// Sao Paulo, texto sem acento, desgaste e numeracao (protocolos e ids).
import { Decimal128 } from 'mongodb';

export const FUSO = 'America/Sao_Paulo';

// Hora de Sao Paulo ('2026-01-06 14:00:00' ou '2026-01-06') -> Date (UTC).
// O MongoDB guarda datas em UTC; a conversao respeita o horario de verao
// que existiu ate 2019 (datas de cadastro e de lancamento sao antigas).
const partesSp = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function horaEmSaoPaulo(data) {
  const p = Object.fromEntries(partesSp.formatToParts(data).map((x) => [x.type, x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
export function deSaoPaulo(texto) {
  if (texto === null || texto === undefined) return null;
  const m = String(texto).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?/);
  if (!m) throw new Error(`Data invalida: ${texto}`);
  const ms = m[7] ? Number(m[7].slice(0, 3).padEnd(3, '0')) : 0;
  const alvo = Date.UTC(m[1], m[2] - 1, m[3], m[4] ?? 0, m[5] ?? 0, m[6] ?? 0);
  let utc = alvo + 3 * 3600_000; // Sao Paulo esta 3 horas atras de UTC (ou 2, no horario de verao)
  for (let i = 0; i < 2; i++) utc += alvo - horaEmSaoPaulo(new Date(utc));
  return new Date(utc + ms);
}

// Date -> texto no horario de Sao Paulo, no mesmo formato do T1.
export function textoDataHora(data) {
  if (!data) return null;
  return new Date(horaEmSaoPaulo(data)).toISOString().slice(0, 19).replace('T', ' ');
}
export const textoDia = (data) => (data ? textoDataHora(data).slice(0, 10) : null);

// Expressoes de agregacao com o mesmo formato de texto.
export const exprDataHora = (campo) => ({ $dateToString: { date: campo, format: '%Y-%m-%d %H:%M:%S', timezone: FUSO } });
export const exprDia = (campo) => ({ $dateToString: { date: campo, format: '%Y-%m-%d', timezone: FUSO } });

// Texto em minusculas e sem acento (busca e ordem alfabetica do catalogo),
// com as mesmas letras que o fn_sem_acento do T1 trocava.
const COM_ACENTO = 'áàâãäéèêëíìîïóòôõöúùûüç';
const SEM_ACENTO = 'aaaaaeeeeiiiiooooouuuuc';
export const semAcento = (texto) =>
  texto == null ? null
    : [...String(texto).toLowerCase()].map((c) => {
      const i = COM_ACENTO.indexOf(c);
      return i < 0 ? c : SEM_ACENTO[i];
    }).join('');

// Desgaste a partir do float.
export function desgaste(float) {
  if (float === null || float === undefined) return null;
  const f = Number(float);
  if (f < 0.07) return 'FN';
  if (f < 0.15) return 'MW';
  if (f < 0.38) return 'FT';
  if (f < 0.45) return 'WW';
  return 'BS';
}
export const NOMES_DESGASTE = {
  FN: 'Factory New', MW: 'Minimal Wear', FT: 'Field-Tested', WW: 'Well-Worn', BS: 'Battle-Scarred',
};
export const exprNomeDesgaste = (campo) => ({
  $switch: {
    branches: Object.entries(NOMES_DESGASTE).map(([cod, nome]) => ({ case: { $eq: [campo, cod] }, then: nome })),
    default: null,
  },
});

// Arredonda como o ROUND do PostgreSQL (meio para longe do zero); o $round
// do MongoDB arredonda o meio para o par. Trabalha com decimal exato.
export const exprArredondar = (expr, casas) => ({
  $let: {
    vars: { v: { $toDecimal: expr } },
    in: {
      $cond: [
        { $eq: ['$$v', null] }, null,
        { $trunc: [{ $add: ['$$v', { $multiply: [{ $cond: [{ $gte: ['$$v', 0] }, 1, -1] }, Decimal128.fromString((0.5 / 10 ** casas).toFixed(casas + 1))] }] }, casas] },
      ],
    },
  },
});

// Numero decimal exato (dinheiro e float) a partir de texto ou numero.
export const decimal = (valor) => (valor === null || valor === undefined ? null : Decimal128.fromString(String(valor)));

// Decimal como o NUMERIC do T1: '0.00000000' e nao '0E-8' (o Decimal128
// usa notacao cientifica para zero e numeros muito pequenos).
export function textoDecimal(valor) {
  const texto = valor.toString();
  const m = texto.match(/^(-?)(\d)(?:\.(\d+))?E([+-]\d+)$/);
  if (!m) return semZeroNegativo(texto);
  const digitos = m[2] + (m[3] ?? '');
  const casas = (m[3] ?? '').length - Number(m[4]);
  if (casas <= 0) return texto;
  const inteiro = digitos.length > casas ? digitos.slice(0, digitos.length - casas) : '0';
  const fracao = digitos.slice(-casas).padStart(casas, '0');
  return semZeroNegativo(`${m[1]}${inteiro}.${fracao}`);
}
// '-0.0' vira '0.0', como no PostgreSQL.
const semZeroNegativo = (texto) => (/^-0(\.0+)?$/.test(texto) ? texto.slice(1) : texto);

// Resultado pronto para a API: decimais viram texto (como o NUMERIC do T1)
// e datas viram texto no horario de Sao Paulo.
export function limpar(valor) {
  if (valor === null || valor === undefined) return valor ?? null;
  if (valor instanceof Decimal128) return textoDecimal(valor);
  if (valor instanceof Date) return textoDataHora(valor);
  if (Array.isArray(valor)) return valor.map(limpar);
  if (typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, limpar(v)]));
  }
  return valor;
}

// Proximo numero de um contador (ids novos, protocolos e tickets).
export async function proximo(db, nome, session) {
  const r = await db.collection('contadores').findOneAndUpdate(
    { _id: nome }, { $inc: { valor: 1 } }, { upsert: true, returnDocument: 'after', session },
  );
  return r.valor;
}

// Numero com pelo menos 4 digitos (VND-2026-0013); cresce depois de 9999.
export const numeroProtocolo = (prefixo, data, numero) =>
  `${prefixo}-${textoDia(data).slice(0, 4)}-${String(numero).padStart(4, '0')}`;
