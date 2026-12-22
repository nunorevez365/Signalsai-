import { DEFAULT_SYMBOLS } from '../config/ctraderProtocol';
import type {
  CTraderCredentials,
  ConnectionMode,
  DailyProtectionConfig,
  ManualTradeLog,
  StrategyConfig,
} from '../types/trading';

const KEYS = {
  MODE: 'signalsai_mode_v1',
  CREDS: 'signalsai_ctrader_creds_v1',
  STRATEGY: 'signalsai_strategy_v1',
  PROTECTION: 'signalsai_protection_v1',
  LOGS: 'signalsai_trade_logs_v1',
  UNLOCK_DATE: 'signalsai_manual_unlock_date_v1',
  SIGNALS_TAKEN: 'signalsai_signals_taken_v1',
};

export const DEFAULT_CREDENTIALS: CTraderCredentials = {
  clientId: '',
  clientSecret: '',
  accessToken: '',
  refreshToken: '',
  preferredAccountId: '',
  useServerRefreshProxy: true,
};

export const DEFAULT_STRATEGY_CONFIG: StrategyConfig = {
  momentumMode: 'RSI_MACD',
  minConfluenceScore: 65,
  maxSpreadToSlPct: 15,
  maxSpreadMultiplier: 1.0,
  maxStretchAtr: 1.5,
  minRiskReward: 1.8,
  enforceSessionFilter: false, // Permite testar a qualquer hora; o utilizador pode ativar bloqueio estrito Londres/NY
  allowAsiaSession: false,
  watchedSymbols: DEFAULT_SYMBOLS.map((s) => s.symbol),
  aiExplanationEnabled: true,
};

export const DEFAULT_PROTECTION_CONFIG: DailyProtectionConfig = {
  accountBalanceEur: 10.0,
  leverage: 500, // Fusion Markets offshore default (também suporta 1:30 ESMA)
  riskPerTradePct: 5, // 0,50 € por operação numa banca de 10 €
  dailyTargetEur: 1.0, // +1,00 € (+10%)
  dailyStopLossEur: 1.0, // -1,00 € (-10%)
  maxDailySignals: 3,
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<T>;
    if (typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)) {
      return { ...fallback, ...parsed };
    }
    return (parsed as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export const storage = {
  getMode: (): ConnectionMode => {
    const val = safeRead<string>(KEYS.MODE, 'simulator');
    return val === 'demo' || val === 'live' ? val : 'simulator';
  },
  setMode: (mode: ConnectionMode) => safeWrite(KEYS.MODE, mode),

  getCredentials: (): CTraderCredentials => safeRead(KEYS.CREDS, DEFAULT_CREDENTIALS),
  setCredentials: (creds: CTraderCredentials) => safeWrite(KEYS.CREDS, creds),

  getStrategyConfig: (): StrategyConfig => safeRead(KEYS.STRATEGY, DEFAULT_STRATEGY_CONFIG),
  setStrategyConfig: (cfg: StrategyConfig) => safeWrite(KEYS.STRATEGY, cfg),

  getProtectionConfig: (): DailyProtectionConfig =>
    safeRead(KEYS.PROTECTION, DEFAULT_PROTECTION_CONFIG),
  setProtectionConfig: (cfg: DailyProtectionConfig) => safeWrite(KEYS.PROTECTION, cfg),

  getTradeLogs: (): ManualTradeLog[] => safeRead<ManualTradeLog[]>(KEYS.LOGS, []),
  setTradeLogs: (logs: ManualTradeLog[]) => safeWrite(KEYS.LOGS, logs),

  getManualUnlockDate: (): string => safeRead<string>(KEYS.UNLOCK_DATE, ''),
  setManualUnlockDate: (dateLisbon: string) => safeWrite(KEYS.UNLOCK_DATE, dateLisbon),

  getSignalsTakenMap: (): Record<string, number> =>
    safeRead<Record<string, number>>(KEYS.SIGNALS_TAKEN, {}),
  setSignalsTakenMap: (map: Record<string, number>) => safeWrite(KEYS.SIGNALS_TAKEN, map),
};
