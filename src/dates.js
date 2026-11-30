// Datas como strings 'YYYY-MM-DD' no calendário local; nunca usa toISOString (UTC).

const pad = (n) => String(n).padStart(2, '0');

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function paraUtcMs(s) {
  const [a, m, d] = s.split('-').map(Number);
  return Date.UTC(a, m - 1, d);
}

export function daysBetween(a, b) {
  return Math.round((paraUtcMs(b) - paraUtcMs(a)) / 86400000);
}

export function addDays(date, n) {
  const d = new Date(paraUtcMs(date) + n * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// Dia da semana (0 = domingo) a partir da string, sem deslocamento de fuso.
export function weekday(date) {
  return new Date(paraUtcMs(date)).getUTCDay();
}
