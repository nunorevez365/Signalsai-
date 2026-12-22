import { SYMBOL_SPEC_MAP } from '../config/ctraderProtocol';
import type {
  Candle,
  ConnectionMode,
  DailyProtectionConfig,
  Direction,
  FairValueGap,
  H1Analysis,
  LiquiditySweep,
  M15Analysis,
  M5Analysis,
  MarketQuote,
  OrderBlock,
  QualityFilterResult,
  StrategyConfig,
  SymbolSpec,
  Timeframe,
  TradingSignal,
} from '../types/trading';
import { calculateRiskPlan } from './riskCalculator';
import { getLisbonSessionInfo } from './sessionFilter';

// ==================== DETERMINISTIC INDICATORS ====================

export function calcSMA(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const slice = values.slice(-Math.min(period, values.length));
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return sum / slice.length;
}

export function calcEMAArray(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

export function calcATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose),
    );
    trs.push(tr);
  }
  const slice = trs.slice(-Math.min(period, trs.length));
  return slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
}

export function calcRSI(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  const start = closes.length - period;
  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

export function calcMACD(closes: number[]): {
  macd: number;
  signal: number;
  histogram: number;
  prevHistogram: number;
  cross: 'BULLISH' | 'BEARISH' | 'NONE';
} {
  if (closes.length < 30) {
    return { macd: 0, signal: 0, histogram: 0, prevHistogram: 0, cross: 'NONE' };
  }
  const ema12 = calcEMAArray(closes, 12);
  const ema26 = calcEMAArray(closes, 26);
  const macdLine = ema12.map((v, i) => v - ema26[i]);
  const signalLine = calcEMAArray(macdLine, 9);

  const last = macdLine.length - 1;
  const hist = macdLine[last] - signalLine[last];
  const prevHist = macdLine[last - 1] - signalLine[last - 1];

  let cross: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (hist > prevHist && (prevHist <= 0 || hist > 0)) cross = 'BULLISH';
  else if (hist < prevHist && (prevHist >= 0 || hist < 0)) cross = 'BEARISH';

  return {
    macd: macdLine[last],
    signal: signalLine[last],
    histogram: hist,
    prevHistogram: prevHist,
    cross,
  };
}

export function calcFisherTransform(
  candles: Candle[],
  period = 10,
): { value: number; signal: number; cross: 'BULLISH' | 'BEARISH' | 'NONE' } {
  if (candles.length < period + 3) {
    return { value: 0, signal: 0, cross: 'NONE' };
  }

  let prevValue = 0;
  let prevFisher = 0;
  const fisherSeries: number[] = [];

  for (let i = period; i < candles.length; i++) {
    const window = candles.slice(i - period, i + 1);
    const highest = Math.max(...window.map((c) => c.high));
    const lowest = Math.min(...window.map((c) => c.low));
    const mid = (candles[i].high + candles[i].low) / 2;
    const range = Math.max(highest - lowest, 1e-9);
    const raw = 0.66 * ((mid - lowest) / range - 0.5) + 0.67 * prevValue;
    const clamped = Math.max(-0.999, Math.min(0.999, raw));
    const fisher = 0.5 * Math.log((1 + clamped) / (1 - clamped)) + 0.5 * prevFisher;
    fisherSeries.push(fisher);
    prevValue = clamped;
    prevFisher = fisher;
  }

  const value = Number((fisherSeries[fisherSeries.length - 1] ?? 0).toFixed(2));
  const signal = Number((fisherSeries[fisherSeries.length - 2] ?? 0).toFixed(2));
  const prevSignal = Number((fisherSeries[fisherSeries.length - 3] ?? 0).toFixed(2));

  let cross: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (value > signal && signal <= prevSignal) cross = 'BULLISH';
  else if (value < signal && signal >= prevSignal) cross = 'BEARISH';
  else if (value > signal) cross = 'BULLISH';
  else if (value < signal) cross = 'BEARISH';

  return { value, signal, cross };
}

// ==================== STEP 1: H1 MACRO TREND FILTER ====================

export function analyzeH1(candles: Candle[], spec: SymbolSpec): H1Analysis {
  if (candles.length < 30) {
    return {
      bias: 'NEUTRAL',
      structure: 'RANGO',
      sma200: 0,
      ema50: 0,
      priceAboveSma200: false,
      atr: 0,
      score: 0,
      summary: 'Histórico H1 insuficiente para validar tendência macro.',
    };
  }

  const closes = candles.map((c) => c.close);
  const lastPrice = closes[closes.length - 1];
  const sma200 = Number(calcSMA(closes, 200).toFixed(spec.digits));
  const ema50Arr = calcEMAArray(closes, 50);
  const ema50 = Number(ema50Arr[ema50Arr.length - 1].toFixed(spec.digits));
  const atr = calcATR(candles, 14);
  const priceAboveSma200 = lastPrice > sma200;

  // Detect swing highs and lows (pivot window = 3)
  const recent = candles.slice(-80);
  const swingHighs: number[] = [];
  const swingLows: number[] = [];
  for (let i = 3; i < recent.length - 3; i++) {
    const h = recent[i].high;
    const l = recent[i].low;
    if (
      h >= recent[i - 1].high &&
      h >= recent[i - 2].high &&
      h >= recent[i + 1].high &&
      h >= recent[i + 2].high
    ) {
      swingHighs.push(h);
    }
    if (
      l <= recent[i - 1].low &&
      l <= recent[i - 2].low &&
      l <= recent[i + 1].low &&
      l <= recent[i + 2].low
    ) {
      swingLows.push(l);
    }
  }

  const lastSH = swingHighs[swingHighs.length - 1] ?? lastPrice;
  const prevSH = swingHighs[swingHighs.length - 2] ?? lastSH;
  const lastSL = swingLows[swingLows.length - 1] ?? lastPrice;
  const prevSL = swingLows[swingLows.length - 2] ?? lastSL;

  const isHHHL = lastSH >= prevSH && lastSL >= prevSL && lastPrice >= ema50 - atr * 0.4;
  const isLHLL = lastSH <= prevSH && lastSL <= prevSL && lastPrice <= ema50 + atr * 0.4;

  let structure: H1Analysis['structure'] = 'RANGO';
  let bias: H1Analysis['bias'] = 'NEUTRAL';
  let score = 8;

  if (isHHHL && priceAboveSma200) {
    structure = 'HH/HL';
    bias = 'BULLISH';
    score = lastPrice > ema50 ? 25 : 21;
  } else if (isLHLL && !priceAboveSma200) {
    structure = 'LH/LL';
    bias = 'BEARISH';
    score = lastPrice < ema50 ? 25 : 21;
  } else if (priceAboveSma200 && lastPrice > ema50) {
    structure = 'HH/HL';
    bias = 'BULLISH';
    score = 18;
  } else if (!priceAboveSma200 && lastPrice < ema50) {
    structure = 'LH/LL';
    bias = 'BEARISH';
    score = 18;
  }

  const summary =
    bias === 'BULLISH'
      ? `Tendência H1 de alta (${structure}) com preço acima da SMA 200 (${sma200.toFixed(spec.digits)}).`
      : bias === 'BEARISH'
        ? `Tendência H1 de baixa (${structure}) com preço abaixo da SMA 200 (${sma200.toFixed(spec.digits)}).`
        : `Estrutura H1 indefinida (${structure}) junto à SMA 200 (${sma200.toFixed(spec.digits)}).`;

  return {
    bias,
    structure,
    sma200,
    ema50,
    priceAboveSma200,
    atr,
    score,
    summary,
  };
}

// ==================== STEP 2: M15 INSTITUTIONAL / SMART MONEY ====================

export function analyzeM15(
  candles: Candle[],
  h1Bias: H1Analysis['bias'],
  spec: SymbolSpec,
): M15Analysis {
  const atr = calcATR(candles, 14);
  if (candles.length < 25 || atr <= 0 || h1Bias === 'NEUTRAL') {
    return {
      alignedZoneFound: false,
      activeOrderBlock: null,
      activeFvg: null,
      recentSweep: null,
      priceInZone: false,
      distanceToZoneAtr: 99,
      atr,
      score: 0,
      summary: 'Sem bias H1 direcional ou velas M15 insuficientes para zonas institucionais.',
    };
  }

  const currentPrice = candles[candles.length - 1].close;
  const lookback = candles.slice(-45);
  let activeOrderBlock: OrderBlock | null = null;
  let activeFvg: FairValueGap | null = null;
  let recentSweep: LiquiditySweep | null = null;

  // 1. Detect Order Blocks (last opposing candle before displacement > 1.2 * ATR breaking local swing)
  for (let i = lookback.length - 4; i >= 5; i--) {
    const ob = lookback[i];
    const next1 = lookback[i + 1];
    const next2 = lookback[i + 2];
    const priorWindow = lookback.slice(Math.max(0, i - 6), i);
    const priorHigh = Math.max(...priorWindow.map((c) => c.high));
    const priorLow = Math.min(...priorWindow.map((c) => c.low));

    if (h1Bias === 'BULLISH') {
      const isBearishCandle = ob.close < ob.open;
      const impulse = Math.max(next1.close, next2.close) - ob.low;
      const breaksHigh = Math.max(next1.high, next2.high) > priorHigh;
      if (isBearishCandle && impulse >= atr * 1.25 && breaksHigh) {
        const subsequentLow = Math.min(...lookback.slice(i + 2).map((c) => c.low));
        activeOrderBlock = {
          type: 'BULLISH',
          high: ob.high,
          low: ob.low,
          timestamp: ob.timestamp,
          structureType: 'BOS',
          mitigated: subsequentLow < ob.low - atr * 0.25,
        };
        break;
      }
    } else {
      const isBullishCandle = ob.close > ob.open;
      const impulse = ob.high - Math.min(next1.close, next2.close);
      const breaksLow = Math.min(next1.low, next2.low) < priorLow;
      if (isBullishCandle && impulse >= atr * 1.25 && breaksLow) {
        const subsequentHigh = Math.max(...lookback.slice(i + 2).map((c) => c.high));
        activeOrderBlock = {
          type: 'BEARISH',
          high: ob.high,
          low: ob.low,
          timestamp: ob.timestamp,
          structureType: 'BOS',
          mitigated: subsequentHigh > ob.high + atr * 0.25,
        };
        break;
      }
    }
  }

  // 2. Detect unfilled Fair Value Gaps (FVG)
  for (let i = lookback.length - 2; i >= 2; i--) {
    const c0 = lookback[i - 2];
    const c2 = lookback[i];
    const after = lookback.slice(i + 1);

    if (h1Bias === 'BULLISH' && c2.low > c0.high && c2.low - c0.high >= atr * 0.2) {
      const filled = after.some((c) => c.low <= c0.high);
      if (!filled) {
        activeFvg = {
          type: 'BULLISH',
          top: c2.low,
          bottom: c0.high,
          timestamp: lookback[i - 1].timestamp,
          filled: false,
        };
        break;
      }
    } else if (h1Bias === 'BEARISH' && c0.low > c2.high && c0.low - c2.high >= atr * 0.2) {
      const filled = after.some((c) => c.high >= c0.low);
      if (!filled) {
        activeFvg = {
          type: 'BEARISH',
          top: c0.low,
          bottom: c2.high,
          timestamp: lookback[i - 1].timestamp,
          filled: false,
        };
        break;
      }
    }
  }

  // 3. Detect recent Liquidity Sweep (wick sweeps prior swing high/low and closes back)
  for (let i = lookback.length - 1; i >= lookback.length - 18 && i >= 6; i--) {
    const bar = lookback[i];
    const prevSlice = lookback.slice(i - 6, i);
    const localLow = Math.min(...prevSlice.map((c) => c.low));
    const localHigh = Math.max(...prevSlice.map((c) => c.high));

    if (h1Bias === 'BULLISH' && bar.low < localLow && bar.close > localLow) {
      recentSweep = {
        type: 'BULLISH',
        sweptLevel: localLow,
        timestamp: bar.timestamp,
      };
      break;
    }
    if (h1Bias === 'BEARISH' && bar.high > localHigh && bar.close < localHigh) {
      recentSweep = {
        type: 'BEARISH',
        sweptLevel: localHigh,
        timestamp: bar.timestamp,
      };
      break;
    }
  }

  // Calculate zone proximity relative to ATR
  const zoneLow = activeOrderBlock?.low ?? activeFvg?.bottom ?? recentSweep?.sweptLevel ?? currentPrice;
  const zoneHigh = activeOrderBlock?.high ?? activeFvg?.top ?? recentSweep?.sweptLevel ?? currentPrice;
  const zoneCenter = (zoneLow + zoneHigh) / 2;

  const distRaw =
    currentPrice >= zoneLow && currentPrice <= zoneHigh
      ? 0
      : Math.min(Math.abs(currentPrice - zoneLow), Math.abs(currentPrice - zoneHigh));
  const distanceToZoneAtr = Number((distRaw / Math.max(atr, spec.pipSize)).toFixed(2));
  const priceInZone = distanceToZoneAtr <= 0.85;

  let score = 0;
  const detectedParts: string[] = [];
  if (activeOrderBlock && !activeOrderBlock.mitigated) {
    score += 14;
    detectedParts.push(`Order Block ${activeOrderBlock.structureType}`);
  }
  if (activeFvg) {
    score += 8;
    detectedParts.push('FVG ativo');
  }
  if (recentSweep) {
    score += 5;
    detectedParts.push('Varrimento de Liquidez');
  }
  if (priceInZone && detectedParts.length > 0) {
    score += 3;
  } else if (distanceToZoneAtr > 1.5) {
    score = Math.max(0, score - 6);
  }
  score = Math.min(30, score);

  const alignedZoneFound = detectedParts.length > 0;
  const summary = alignedZoneFound
    ? `${detectedParts.join(' + ')} em M15 (${priceInZone ? 'preço na zona' : `distância ${distanceToZoneAtr}x ATR`}, centro ${zoneCenter.toFixed(spec.digits)}).`
    : 'Nenhuma zona institucional M15 alinhada detetada neste momento.';

  return {
    alignedZoneFound,
    activeOrderBlock,
    activeFvg,
    recentSweep,
    priceInZone,
    distanceToZoneAtr,
    atr,
    score,
    summary,
  };
}

// ==================== STEP 3: M5 ENTRY TRIGGER & MOMENTUM ====================

export function analyzeM5(
  candles: Candle[],
  h1Bias: H1Analysis['bias'],
  m15Analysis: M15Analysis,
  config: StrategyConfig,
  spec: SymbolSpec,
): M5Analysis {
  const atr = calcATR(candles, 14);
  const closes = candles.map((c) => c.close);
  const rsi14 = calcRSI(closes, 14);
  const macd = calcMACD(closes);
  const fisher = calcFisherTransform(candles, 10);

  if (candles.length < 20 || atr <= 0 || h1Bias === 'NEUTRAL') {
    return {
      rejectionCandle: false,
      candlePattern: 'Sem gatilho',
      momentumMode: config.momentumMode,
      rsi14,
      macdHistogram: macd.histogram,
      macdCross: macd.cross,
      fisherValue: fisher.value,
      fisherSignal: fisher.signal,
      fisherCross: fisher.cross,
      momentumAligned: false,
      stretchAtrMultiple: 0,
      isStretched: false,
      atr,
      score: 0,
      summary: 'A aguardar alinhamento H1/M15 para confirmar gatilho em M5.',
    };
  }

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const prev2 = candles[candles.length - 3];

  const checkRejection = (bar: Candle, prior: Candle): string | null => {
    const body = Math.abs(bar.close - bar.open);
    const upperWick = bar.high - Math.max(bar.open, bar.close);
    const lowerWick = Math.min(bar.open, bar.close) - bar.low;
    const range = Math.max(bar.high - bar.low, spec.pipSize);

    if (h1Bias === 'BULLISH') {
      if (lowerWick >= body * 1.4 && bar.close >= bar.open - atr * 0.15) {
        return 'Pin Bar / Rejeição Inferior';
      }
      if (bar.close > bar.open && prior.close < prior.open && bar.close >= prior.open) {
        return 'Engolfo de Alta';
      }
      if (bar.close > bar.open && body >= atr * 0.45 && (bar.high - bar.close) / range < 0.3) {
        return 'Vela de Confirmação Compradora';
      }
    } else {
      if (upperWick >= body * 1.4 && bar.close <= bar.open + atr * 0.15) {
        return 'Estrela Cadente / Rejeição Superior';
      }
      if (bar.close < bar.open && prior.close > prior.open && bar.close <= prior.open) {
        return 'Engolfo de Baixa';
      }
      if (bar.close < bar.open && body >= atr * 0.45 && (bar.close - bar.low) / range < 0.3) {
        return 'Vela de Confirmação Vendedora';
      }
    }
    return null;
  };

  const detectedPattern =
    checkRejection(last, prev) || checkRejection(prev, prev2) || 'Sem confirmação de vela';
  const rejectionCandle = detectedPattern !== 'Sem confirmação de vela';

  let momentumAligned = false;
  if (config.momentumMode === 'RSI_MACD') {
    if (h1Bias === 'BULLISH') {
      momentumAligned = macd.cross === 'BULLISH' && rsi14 >= 38 && rsi14 <= 68;
    } else {
      momentumAligned = macd.cross === 'BEARISH' && rsi14 >= 32 && rsi14 <= 62;
    }
  } else {
    momentumAligned =
      (h1Bias === 'BULLISH' && fisher.cross === 'BULLISH' && fisher.value < 1.8) ||
      (h1Bias === 'BEARISH' && fisher.cross === 'BEARISH' && fisher.value > -1.8);
  }

  // Anti-stretch check: compare current price distance vs EMA 20 and M15 zone in ATR multiples
  const ema20Arr = calcEMAArray(closes, 20);
  const ema20 = ema20Arr[ema20Arr.length - 1] ?? last.close;
  const distEmaAtr = Math.abs(last.close - ema20) / Math.max(atr, spec.pipSize);
  const stretchAtrMultiple = Number(
    Math.max(distEmaAtr, m15Analysis.alignedZoneFound ? m15Analysis.distanceToZoneAtr : distEmaAtr).toFixed(2),
  );
  const isStretched = stretchAtrMultiple > config.maxStretchAtr;

  let score = 0;
  if (rejectionCandle) score += 12;
  if (momentumAligned) score += 10;
  if (!isStretched) score += 3;
  else score = Math.max(0, score - 8);

  const momentumText =
    config.momentumMode === 'RSI_MACD'
      ? `RSI(14) ${rsi14} · MACD ${macd.cross === 'BULLISH' ? 'Alta' : macd.cross === 'BEARISH' ? 'Baixa' : 'Neutro'}`
      : `Fisher ${fisher.value.toFixed(2)} / Sinal ${fisher.signal.toFixed(2)}`;

  const summary = `${detectedPattern} em M5 · ${momentumText}${isStretched ? ` · Preço esticado (${stretchAtrMultiple}x ATR)` : ''}.`;

  return {
    rejectionCandle,
    candlePattern: detectedPattern,
    momentumMode: config.momentumMode,
    rsi14,
    macdHistogram: macd.histogram,
    macdCross: macd.cross,
    fisherValue: fisher.value,
    fisherSignal: fisher.signal,
    fisherCross: fisher.cross,
    momentumAligned,
    stretchAtrMultiple,
    isStretched,
    atr,
    score: Math.min(25, score),
    summary,
  };
}

// ==================== FULL MULTI-TIMEFRAME EVALUATION ====================

export function evaluateSymbolSignal(
  symbol: string,
  quote: MarketQuote | undefined,
  candlesByTf: Partial<Record<Timeframe, Candle[]>>,
  strategyConfig: StrategyConfig,
  protectionConfig: DailyProtectionConfig,
  connectionMode: ConnectionMode,
): TradingSignal | null {
  const spec = SYMBOL_SPEC_MAP[symbol];
  const h1Candles = candlesByTf.H1;
  const m15Candles = candlesByTf.M15;
  const m5Candles = candlesByTf.M5;

  if (!spec || !quote || !h1Candles?.length || !m15Candles?.length || !m5Candles?.length) {
    return null;
  }

  const h1 = analyzeH1(h1Candles, spec);
  const direction: Direction = h1.bias === 'BEARISH' ? 'SELL' : 'BUY';
  const m15 = analyzeM15(m15Candles, h1.bias, spec);
  const m5 = analyzeM5(m5Candles, h1.bias, m15, strategyConfig, spec);

  // Entry price uses realistic Ask for BUY and Bid for SELL
  const entryPrice = Number((direction === 'BUY' ? quote.ask : quote.bid).toFixed(spec.digits));
  const refAtr = Math.max(m15.atr, m5.atr * 2, spec.pipSize * 4);

  // Deterministic Stop Loss anchored beyond institutional M15 structure + 0.35x ATR buffer
  let rawStopLoss: number;
  if (direction === 'BUY') {
    const structLow = Math.min(
      m15.activeOrderBlock?.low ?? entryPrice - refAtr,
      m15.recentSweep?.sweptLevel ?? entryPrice - refAtr,
      Math.min(...m5Candles.slice(-6).map((c) => c.low)),
    );
    rawStopLoss = structLow - refAtr * 0.35;
    const dist = entryPrice - rawStopLoss;
    const clampedDist = Math.max(refAtr * 0.9, Math.min(refAtr * 2.1, dist));
    rawStopLoss = entryPrice - clampedDist;
  } else {
    const structHigh = Math.max(
      m15.activeOrderBlock?.high ?? entryPrice + refAtr,
      m15.recentSweep?.sweptLevel ?? entryPrice + refAtr,
      Math.max(...m5Candles.slice(-6).map((c) => c.high)),
    );
    rawStopLoss = structHigh + refAtr * 0.35;
    const dist = rawStopLoss - entryPrice;
    const clampedDist = Math.max(refAtr * 0.9, Math.min(refAtr * 2.1, dist));
    rawStopLoss = entryPrice + clampedDist;
  }

  const stopLoss = Number(rawStopLoss.toFixed(spec.digits));
  const slDistPrice = Math.abs(entryPrice - stopLoss);
  const stopLossPips = Number(Math.max(1, slDistPrice / spec.pipSize).toFixed(1));

  // Take Profit levels based on R:R (TP1 = max(minRR, 2.0), TP2 = 3.0)
  const tp1Mult = Math.max(strategyConfig.minRiskReward, 2.0);
  const tp2Mult = Math.max(tp1Mult + 1.0, 3.0);
  const takeProfit1 = Number(
    (direction === 'BUY' ? entryPrice + slDistPrice * tp1Mult : entryPrice - slDistPrice * tp1Mult).toFixed(
      spec.digits,
    ),
  );
  const takeProfit2 = Number(
    (direction === 'BUY' ? entryPrice + slDistPrice * tp2Mult : entryPrice - slDistPrice * tp2Mult).toFixed(
      spec.digits,
    ),
  );

  const tp1Pips = Number((stopLossPips * tp1Mult).toFixed(1));
  const tp2Pips = Number((stopLossPips * tp2Mult).toFixed(1));
  const riskRewardRatio = Number((tp1Pips / Math.max(0.1, stopLossPips)).toFixed(2));

  // Risk & Margin calculation for EUR balance
  const risk = calculateRiskPlan(spec, stopLossPips, tp1Pips, tp2Pips, protectionConfig);

  // ==================== STEP 4: MANDATORY QUALITY FILTERS ====================
  const maxAllowedSpreadPips = Number(
    (spec.maxSpreadPipsDefault * strategyConfig.maxSpreadMultiplier).toFixed(1),
  );
  const spreadToSlPct = Number(((quote.spreadPips / Math.max(0.1, stopLossPips)) * 100).toFixed(1));
  const spreadOk =
    quote.spreadPips <= maxAllowedSpreadPips && spreadToSlPct <= strategyConfig.maxSpreadToSlPct;

  const session = getLisbonSessionInfo();
  // Em modo Simulador ao fim de semana ou fora de hora, informamos a sessão real de Lisboa,
  // e só bloqueamos quando enforceSessionFilter está ativo fora de Londres/NY (e Ásia se desativada).
  const sessionOk =
    !strategyConfig.enforceSessionFilter ||
    session.isPrioritySession ||
    (strategyConfig.allowAsiaSession && session.isAsiaSession) ||
    (connectionMode === 'simulator' && session.isWeekend);

  const rrOk = riskRewardRatio >= strategyConfig.minRiskReward;
  const notStretchedOk = !m5.isStretched;

  const blockedReasons: string[] = [];
  if (h1.bias === 'NEUTRAL') {
    blockedReasons.push('Tendência H1 neutra ou em consolidação.');
  }
  if (!spreadOk) {
    if (quote.spreadPips > maxAllowedSpreadPips) {
      blockedReasons.push(
        `Spread atual (${quote.spreadPips} pips) acima do limite (${maxAllowedSpreadPips} pips).`,
      );
    }
    if (spreadToSlPct > strategyConfig.maxSpreadToSlPct) {
      blockedReasons.push(
        `Spread representa ${spreadToSlPct}% do Stop Loss (máximo permitido: ${strategyConfig.maxSpreadToSlPct}%).`,
      );
    }
  }
  if (!sessionOk) {
    blockedReasons.push(
      `Fora das sessões prioritárias (${session.sessionName} · ${session.lisbonTime} Lisboa).`,
    );
  }
  if (!notStretchedOk) {
    blockedReasons.push(
      `Preço esticado (${m5.stretchAtrMultiple}x ATR > limite ${strategyConfig.maxStretchAtr}x ATR). Evitar perseguir vela.`,
    );
  }
  if (!rrOk) {
    blockedReasons.push(`Relação Risco/Retorno (${riskRewardRatio}:1) abaixo do mínimo (${strategyConfig.minRiskReward}:1).`);
  }

  let qualityScore = 0;
  if (spreadOk) qualityScore += 8;
  if (sessionOk) qualityScore += 5;
  if (rrOk) qualityScore += 4;
  if (notStretchedOk) qualityScore += 3;

  const quality: QualityFilterResult = {
    spreadOk,
    spreadPips: quote.spreadPips,
    maxAllowedSpreadPips,
    spreadToSlPct,
    sessionOk,
    sessionName: session.sessionName,
    lisbonTime: session.lisbonTime,
    rrOk,
    riskRewardRatio,
    notStretchedOk,
    marginViableForBalance: risk.marginSufficient,
    score: Math.min(20, qualityScore),
    blockedReasons,
  };

  const confluenceScore = Math.max(
    0,
    Math.min(100, Math.round(h1.score + m15.score + m5.score + quality.score)),
  );

  let status: TradingSignal['status'] = 'WATCHING';
  if (blockedReasons.length > 0) {
    status = 'BLOCKED';
  } else if (confluenceScore >= strategyConfig.minConfluenceScore) {
    status = 'ACTIVE';
  }

  return {
    id: `${symbol}-${direction}-${Math.floor(quote.updatedAt / 60_000)}`,
    symbol,
    direction,
    status,
    confluenceScore,
    createdAt: quote.updatedAt,
    entryPrice,
    stopLoss,
    takeProfit1,
    takeProfit2,
    riskRewardRatio,
    spreadPips: quote.spreadPips,
    spreadToSlPct,
    h1,
    m15,
    m5,
    quality,
    risk,
    blockedReasons,
  };
}
