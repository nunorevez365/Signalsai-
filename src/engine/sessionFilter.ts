export interface LisbonSessionInfo {
  dateLisbon: string; // YYYY-MM-DD
  lisbonTime: string; // HH:mm
  hourLisbon: number;
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
  sessionName: string;
  isPrioritySession: boolean; // Londres / NY
  isAsiaSession: boolean;
  isWeekend: boolean;
}

/**
 * Calcula a data, hora e sessão de mercado ativa na Hora de Lisboa (Europe/Lisbon).
 */
export function getLisbonSessionInfo(now = new Date()): LisbonSessionInfo {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hourNum = Number(get('hour')) % 24;
  const minute = get('minute');
  const weekdayStr = get('weekday');

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const dayOfWeek = weekdayMap[weekdayStr] ?? now.getUTCDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  let sessionName = 'Fora de Sessão (Baixa Liquidez)';
  let isPrioritySession = false;
  let isAsiaSession = false;

  if (hourNum >= 13 && hourNum < 17) {
    sessionName = 'Sobreposição Londres / Nova Iorque';
    isPrioritySession = true;
  } else if (hourNum >= 8 && hourNum < 13) {
    sessionName = 'Sessão de Londres';
    isPrioritySession = true;
  } else if (hourNum >= 17 && hourNum < 21) {
    sessionName = 'Sessão de Nova Iorque';
    isPrioritySession = true;
  } else if (hourNum >= 0 && hourNum < 8) {
    sessionName = 'Sessão Asiática';
    isAsiaSession = true;
  }

  return {
    dateLisbon: `${year}-${month}-${day}`,
    lisbonTime: `${String(hourNum).padStart(2, '0')}:${minute}`,
    hourLisbon: hourNum,
    dayOfWeek,
    sessionName,
    isPrioritySession,
    isAsiaSession,
    isWeekend,
  };
}
