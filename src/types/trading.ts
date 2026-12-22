export type ConnectionMode = 'simulator' | 'demo' | 'live';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type Timeframe = 'H1' | 'M15' | 'M5';

export type Direction = 'BUY' | 'SELL';

export type MomentumMode = 'RSI_MACD' | 'FISHER';

export interface Candle {
  timestamp: number; // ms epoch
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SymbolSpec {
  symbol: string;
  symbolId: number;
  description: string;
  category: 'Forex' | 'Índices' | 'Metais';
  digits: number;
  pipPosition: number; // e.g. 4 for EURUSD (0.0001), 2 for USDJPY (0.01)
  pipSize: number; // e.g. 0.0001
  contractSize: number; // units per 1.00 lot (100000 for Forex, 100 for XAUUSD, 1 for Indices)
  minLot: number;
  lotStep: number;
  maxSpreadPipsDefault: number;
  basePrice: number;
  typicalSpreadPips: number;
  pipValuePerMicroLotEur: number; // approx EUR per pip at 0.01 lot
  marginRequiredPerMicroLotAt30Eur: number; // approx EUR margin for 0.01 lot at 1:30
}

export interface MarketQuote {
  symbol: string;
  symbolId: number;
  bid: number;
  ask: number;
  spreadPips: number;
  dailyHigh: number;
  dailyLow: number;
  dailyChangePct: number;
  dailyChangePips: number;
  updatedAt: number;
  sparkline: number[];
}

export interface OrderBlock {
  type: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  timestamp: number;
  structureType: 'BOS' | 'CHoCH';
  mitigated: boolean;
}

export interface FairValueGap {
  type: 'BULLISH' | 'BEARISH';
  top: number;
  bottom: number;
  timestamp: number;
  filled: boolean;
}

export interface LiquiditySweep {
  type: 'BULLISH' | 'BEARISH';
  sweptLevel: number;
  timestamp: number;
}

export interface H1Analysis {
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  structure: 'HH/HL' | 'LH/LL' | 'RANGO';
  sma200: number;
  ema50: number;
  priceAboveSma200: boolean;
  atr: number;
  score: number; // 0..25
  summary: string;
}

export interface M15Analysis {
  alignedZoneFound: boolean;
  activeOrderBlock: OrderBlock | null;
  activeFvg: FairValueGap | null;
  recentSweep: LiquiditySweep | null;
  priceInZone: boolean;
  distanceToZoneAtr: number;
  atr: number;
  score: number; // 0..30
  summary: string;
}

export interface M5Analysis {
  rejectionCandle: boolean;
  candlePattern: string;
  momentumMode: MomentumMode;
  rsi14: number;
  macdHistogram: number;
  macdCross: 'BULLISH' | 'BEARISH' | 'NONE';
  fisherValue: number;
  fisherSignal: number;
  fisherCross: 'BULLISH' | 'BEARISH' | 'NONE';
  momentumAligned: boolean;
  stretchAtrMultiple: number;
  isStretched: boolean;
  atr: number;
  score: number; // 0..25
  summary: string;
}

export interface QualityFilterResult {
  spreadOk: boolean;
  spreadPips: number;
  maxAllowedSpreadPips: number;
  spreadToSlPct: number;
  sessionOk: boolean;
  sessionName: string;
  lisbonTime: string;
  rrOk: boolean;
  riskRewardRatio: number;
  notStretchedOk: boolean;
  marginViableForBalance: boolean;
  score: number; // 0..20
  blockedReasons: string[];
}

export interface RiskPlan {
  accountBalanceEur: number;
  leverage: number;
  riskPercentTarget: number;
  riskBudgetEur: number;
  suggestedLot: number;
  minLotEnforced: boolean;
  stopLossPips: number;
  tp1Pips: number;
  tp2Pips: number;
  estimatedRiskEur: number;
  estimatedRiskPctOfBalance: number;
  estimatedTp1Eur: number;
  estimatedTp2Eur: number;
  estimatedMarginEur: number;
  marginSufficient: boolean;
  microAccountWarning: string | null;
}

export interface TradingSignal {
  id: string;
  symbol: string;
  direction: Direction;
  status: 'ACTIVE' | 'BLOCKED' | 'WATCHING';
  confluenceScore: number; // 0..100
  createdAt: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskRewardRatio: number;
  spreadPips: number;
  spreadToSlPct: number;
  h1: H1Analysis;
  m15: M15Analysis;
  m5: M5Analysis;
  quality: QualityFilterResult;
  risk: RiskPlan;
  blockedReasons: string[];
  aiExplanation?: AIExplanation | null;
}

export interface AIExplanation {
  qualityRating: string;
  technicalSummary: string;
  riskChecklist: string;
  generatedAt: number;
}

export interface CTraderAccountInfo {
  accountId: string;
  brokerName: string;
  currency: string;
  balance: number;
  leverage: number;
  isLive: boolean;
  mode: ConnectionMode;
}

export interface CTraderCredentials {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  refreshToken: string;
  preferredAccountId: string;
  useServerRefreshProxy: boolean;
}

export interface StrategyConfig {
  momentumMode: MomentumMode;
  minConfluenceScore: number; // e.g. 68
  maxSpreadToSlPct: number; // default 15%
  maxSpreadMultiplier: number; // multiplier on default symbol spread limit
  maxStretchAtr: number; // default 1.5
  minRiskReward: number; // default 1.8
  enforceSessionFilter: boolean; // London + NY Lisbon time
  allowAsiaSession: boolean;
  watchedSymbols: string[];
  aiExplanationEnabled: boolean;
}

export interface DailyProtectionConfig {
  accountBalanceEur: number;
  leverage: number;
  riskPerTradePct: number; // e.g. 5% (0.50€ on 10€) or 10% (1.00€)
  dailyTargetEur: number; // +1.00€
  dailyStopLossEur: number; // -1.00€ (stored as positive magnitude 1.00)
  maxDailySignals: number; // 3
}

export interface ManualTradeLog {
  id: string;
  dateLisbon: string; // YYYY-MM-DD
  timestamp: number;
  symbol: string;
  direction: Direction;
  lot: number;
  entryPrice: number;
  exitPrice?: number;
  pnlEur: number;
  pips: number;
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  notes?: string;
}

export interface DailyProtectionState {
  dateLisbon: string;
  pnlTodayEur: number;
  tradesCountToday: number;
  signalsTakenToday: number;
  pauseReason: 'NONE' | 'STOP_WIN' | 'STOP_LOSS' | 'MAX_SIGNALS';
  manuallyUnlocked: boolean;
}

export interface DiagnosticLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR' | 'PROTO';
  message: string;
}

export interface OpenPosition {
  positionId: number;
  symbol: string;
  direction: Direction;
  lot: number;
  volumeRaw: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  unrealizedPnlEur: number;
  unrealizedPips: number;
  openedAt: number;
  mode: ConnectionMode;
}

export interface OrderExecutionRequest {
  symbol: string;
  direction: Direction;
  lot: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  comment?: string;
}

export interface OrderExecutionResult {
  ok: boolean;
  positionId?: number;
  executedPrice?: number;
  message: string;
  errorCode?: string;
}

