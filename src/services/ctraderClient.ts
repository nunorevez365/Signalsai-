import {
  CTRADER_ENDPOINTS,
  CTRADER_HEARTBEAT_INTERVAL_MS,
  CTRADER_TOKEN_ENDPOINT,
  DEFAULT_SYMBOLS,
  PROTO_OA_ORDER_TYPE,
  PROTO_OA_PAYLOAD_TYPE,
  PROTO_OA_TRADE_SIDE,
  PROTO_OA_TRENDBAR_PERIOD,
  SYMBOL_SPEC_MAP,
  decodeProtoPrice,
  encodeCTraderVolume,
  encodeRelativeDistance,
  redactSecret,
} from '../config/ctraderProtocol';
import type {
  CTraderAccountInfo,
  CTraderCredentials,
  Candle,
  ConnectionMode,
  ConnectionState,
  DiagnosticLogEntry,
  Direction,
  MarketQuote,
  OpenPosition,
  OrderExecutionRequest,
  OrderExecutionResult,
  SymbolSpec,
  Timeframe,
} from '../types/trading';

export interface CTraderClientHandlers {
  onStatusChange: (status: ConnectionState) => void;
  onAccountUpdate: (account: CTraderAccountInfo) => void;
  onQuoteUpdate: (quote: MarketQuote) => void;
  onCandlesUpdate: (symbol: string, timeframe: Timeframe, candles: Candle[]) => void;
  onPositionsUpdate: (positions: OpenPosition[]) => void;
  onPositionClosed?: (closed: {
    symbol: string;
    direction: Direction;
    lot: number;
    entryPrice: number;
    exitPrice: number;
    pnlEur: number;
    pips: number;
    reason: 'MANUAL' | 'STOP_LOSS' | 'TAKE_PROFIT';
  }) => void;
  onLog: (entry: DiagnosticLogEntry) => void;
}

interface PendingRequest {
  resolve: (payload: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface SimSymbolState {
  spec: SymbolSpec;
  trend: 1 | -1;
  openDay: number;
  dailyHigh: number;
  dailyLow: number;
  price: number;
  spreadPips: number;
  sparkline: number[];
  h1: Candle[];
  m15: Candle[];
  m5: Candle[];
  phaseOffset: number;
}

function makeLog(
  level: DiagnosticLogEntry['level'],
  message: string,
): DiagnosticLogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
    level,
    message,
  };
}

function buildRealisticSimulatedCandles(spec: SymbolSpec, seedIndex: number): SimSymbolState {
  const now = Date.now();
  const trend: 1 | -1 = seedIndex % 2 === 0 ? 1 : -1;
  const pip = spec.pipSize;
  const volatilityPip =
    spec.category === 'Forex' ? 8 : spec.category === 'Metais' ? 18 : 14;

  let seed = (seedIndex + 1) * 9301 + 49297;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const h1: Candle[] = [];
  const h1StepMs = 60 * 60 * 1000;
  let cursor = spec.basePrice - trend * volatilityPip * pip * 38;

  for (let i = 229; i >= 0; i--) {
    const ts = Math.floor((now - i * h1StepMs) / h1StepMs) * h1StepMs;
    const wave = Math.sin((230 - i) * 0.24 + seedIndex) * volatilityPip * pip * 1.4;
    const drift = trend * volatilityPip * pip * 0.22;
    const noise = (rand() - 0.5) * volatilityPip * pip * 0.85;
    const open = cursor;
    const close = Number((open + drift + wave * 0.16 + noise).toFixed(spec.digits));
    const wickUp = (0.25 + rand() * 0.65) * volatilityPip * pip;
    const wickDn = (0.25 + rand() * 0.65) * volatilityPip * pip;
    const high = Number((Math.max(open, close) + wickUp).toFixed(spec.digits));
    const low = Number((Math.min(open, close) - wickDn).toFixed(spec.digits));
    h1.push({
      timestamp: ts,
      open,
      high,
      low,
      close,
      volume: Math.round(400 + rand() * 1100),
    });
    cursor = close;
  }

  const priceShift = spec.basePrice - h1[h1.length - 1].close;
  for (const c of h1) {
    c.open = Number((c.open + priceShift).toFixed(spec.digits));
    c.high = Number((c.high + priceShift).toFixed(spec.digits));
    c.low = Number((c.low + priceShift).toFixed(spec.digits));
    c.close = Number((c.close + priceShift).toFixed(spec.digits));
  }

  const m15: Candle[] = [];
  const m15StepMs = 15 * 60 * 1000;
  const m15Atr = volatilityPip * 0.55 * pip;
  let m15Cursor = spec.basePrice - trend * m15Atr * 6.5;

  for (let i = 89; i >= 0; i--) {
    const ts = Math.floor((now - i * m15StepMs) / m15StepMs) * m15StepMs;
    const idxFromEnd = i;
    const open = m15Cursor;
    let close = open;
    let high = open;
    let low = open;

    if (idxFromEnd === 14) {
      const obBody = -trend * m15Atr * 0.85;
      close = open + obBody;
      const sweepWick = -trend * m15Atr * 0.7;
      high = Math.max(open, close) + (trend === -1 ? Math.abs(sweepWick) : m15Atr * 0.2);
      low = Math.min(open, close) - (trend === 1 ? Math.abs(sweepWick) : m15Atr * 0.2);
    } else if (idxFromEnd === 13 || idxFromEnd === 12) {
      const impulse = trend * m15Atr * (idxFromEnd === 13 ? 1.85 : 1.45);
      close = open + impulse;
      high = Math.max(open, close) + m15Atr * 0.15;
      low = Math.min(open, close) - m15Atr * 0.15;
    } else if (idxFromEnd <= 11 && idxFromEnd >= 3) {
      const pullStep =
        seedIndex % 3 === 2 ? trend * m15Atr * 0.12 : -trend * m15Atr * 0.26;
      close = open + pullStep + (rand() - 0.5) * m15Atr * 0.25;
      high = Math.max(open, close) + m15Atr * 0.25;
      low = Math.min(open, close) - m15Atr * 0.25;
    } else if (idxFromEnd <= 2) {
      const react = trend * m15Atr * (idxFromEnd === 0 ? 0.55 : 0.25);
      close = open + react;
      const rejectWick = m15Atr * 0.65;
      high = Math.max(open, close) + (trend === -1 ? rejectWick : m15Atr * 0.15);
      low = Math.min(open, close) - (trend === 1 ? rejectWick : m15Atr * 0.15);
    } else {
      const step = trend * m15Atr * 0.08 + Math.sin(i * 0.45 + seedIndex) * m15Atr * 0.4;
      close = open + step + (rand() - 0.5) * m15Atr * 0.3;
      high = Math.max(open, close) + (0.2 + rand() * 0.35) * m15Atr;
      low = Math.min(open, close) - (0.2 + rand() * 0.35) * m15Atr;
    }

    m15.push({
      timestamp: ts,
      open: Number(open.toFixed(spec.digits)),
      high: Number(high.toFixed(spec.digits)),
      low: Number(low.toFixed(spec.digits)),
      close: Number(close.toFixed(spec.digits)),
      volume: Math.round(120 + rand() * 380),
    });
    m15Cursor = close;
  }

  const m15Shift = spec.basePrice - m15[m15.length - 1].close;
  for (const c of m15) {
    c.open = Number((c.open + m15Shift).toFixed(spec.digits));
    c.high = Number((c.high + m15Shift).toFixed(spec.digits));
    c.low = Number((c.low + m15Shift).toFixed(spec.digits));
    c.close = Number((c.close + m15Shift).toFixed(spec.digits));
  }

  const m5: Candle[] = [];
  const m5StepMs = 5 * 60 * 1000;
  const m5Atr = volatilityPip * 0.28 * pip;
  let m5Cursor = spec.basePrice - trend * m5Atr * 1.4;

  for (let i = 79; i >= 0; i--) {
    const ts = Math.floor((now - i * m5StepMs) / m5StepMs) * m5StepMs;
    const open = m5Cursor;
    let close = open;
    let high = open;
    let low = open;

    if (i > 12) {
      const drift = Math.sin(i * 0.35 + seedIndex) * m5Atr * 0.55;
      close = open + drift + (rand() - 0.5) * m5Atr * 0.4;
      high = Math.max(open, close) + (0.2 + rand() * 0.4) * m5Atr;
      low = Math.min(open, close) - (0.2 + rand() * 0.4) * m5Atr;
    } else if (i > 2) {
      close = open - trend * m5Atr * 0.38 + (rand() - 0.5) * m5Atr * 0.2;
      high = Math.max(open, close) + m5Atr * 0.25;
      low = Math.min(open, close) - m5Atr * 0.25;
    } else if (i === 2) {
      close = open + trend * m5Atr * 0.25;
      high = Math.max(open, close) + (trend === -1 ? m5Atr * 1.2 : m5Atr * 0.2);
      low = Math.min(open, close) - (trend === 1 ? m5Atr * 1.2 : m5Atr * 0.2);
    } else {
      close = open + trend * m5Atr * (i === 1 ? 0.7 : 0.85);
      high = Math.max(open, close) + m5Atr * 0.18;
      low = Math.min(open, close) - m5Atr * 0.18;
    }

    m5.push({
      timestamp: ts,
      open: Number(open.toFixed(spec.digits)),
      high: Number(high.toFixed(spec.digits)),
      low: Number(low.toFixed(spec.digits)),
      close: Number(close.toFixed(spec.digits)),
      volume: Math.round(45 + rand() * 180),
    });
    m5Cursor = close;
  }

  const m5Shift = spec.basePrice - m5[m5.length - 1].close;
  for (const c of m5) {
    c.open = Number((c.open + m5Shift).toFixed(spec.digits));
    c.high = Number((c.high + m5Shift).toFixed(spec.digits));
    c.low = Number((c.low + m5Shift).toFixed(spec.digits));
    c.close = Number((c.close + m5Shift).toFixed(spec.digits));
  }

  const openDay = h1[Math.max(0, h1.length - 24)].open;
  const recent24 = h1.slice(-24);
  const dailyHigh = Math.max(...recent24.map((c) => c.high));
  const dailyLow = Math.min(...recent24.map((c) => c.low));

  return {
    spec,
    trend,
    openDay,
    dailyHigh,
    dailyLow,
    price: spec.basePrice,
    spreadPips: spec.typicalSpreadPips,
    sparkline: m15.slice(-24).map((c) => c.close),
    h1,
    m15,
    m5,
    phaseOffset: seedIndex * 1.37,
  };
}

export class CTraderClient {
  private ws: WebSocket | null = null;
  private mode: ConnectionMode = 'simulator';
  private credentials: CTraderCredentials | null = null;
  private watchedSymbols: string[] = DEFAULT_SYMBOLS.map((s) => s.symbol);
  private handlers: CTraderClientHandlers;

  private pendingRequests = new Map<string, PendingRequest>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private simTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = false;

  private activeAccountId: number | null = null;
  private brokerSymbolIdByName = new Map<string, number>();
  private symbolNameByBrokerId = new Map<number, string>();
  private simStates = new Map<string, SimSymbolState>();
  private simPositions: OpenPosition[] = [];
  private simBalanceEur = 10;
  private simLeverage = 500;
  private simNextPositionId = 700100;
  private latestQuotes = new Map<string, { bid: number; ask: number }>();

  constructor(handlers: CTraderClientHandlers) {
    this.handlers = handlers;
  }

  public setWatchedSymbols(symbols: string[]) {
    this.watchedSymbols = symbols.length > 0 ? symbols : ['EURUSD', 'AUDUSD'];
  }

  public connect(
    mode: ConnectionMode,
    credentials: CTraderCredentials,
    fallbackBalanceEur = 10,
    fallbackLeverage = 500,
  ) {
    this.disconnect(false);
    this.mode = mode;
    this.credentials = credentials;
    this.simBalanceEur = fallbackBalanceEur;
    this.simLeverage = fallbackLeverage;
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;

    if (mode === 'simulator') {
      this.startSimulator(fallbackBalanceEur, fallbackLeverage);
      return;
    }

    this.connectRealWebSocket(mode, credentials);
  }

  public disconnect(markManual = true) {
    this.manualDisconnect = markManual;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
    for (const [id, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer);
      req.reject(new Error('Ligação encerrada.'));
      this.pendingRequests.delete(id);
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (markManual) {
      this.handlers.onStatusChange('disconnected');
      this.log('INFO', 'Ligação terminada pelo utilizador.');
    }
  }

  /**
   * Envia uma ordem de mercado (ProtoOANewOrderReq) APENAS quando o utilizador clica e confirma.
   * Funciona no Simulador, Conta Demo e Conta Real (requer Access Token com scope "trading").
   */
  public async sendMarketOrder(req: OrderExecutionRequest): Promise<OrderExecutionResult> {
    const spec = SYMBOL_SPEC_MAP[req.symbol];
    if (!spec) {
      return { ok: false, message: `Ativo ${req.symbol} não reconhecido.` };
    }

    const safeLot = Number(Math.max(spec.minLot, req.lot).toFixed(2));
    const volumeRaw = encodeCTraderVolume(safeLot, spec);

    if (this.mode === 'simulator') {
      const state = this.simStates.get(req.symbol);
      const quote = this.latestQuotes.get(req.symbol);
      const fillPrice =
        req.direction === 'BUY'
          ? quote?.ask ?? state?.price ?? req.entryPrice
          : quote?.bid ?? state?.price ?? req.entryPrice;

      const marginNeeded =
        spec.marginRequiredPerMicroLotAt30Eur *
        (30 / Math.max(1, this.simLeverage)) *
        (safeLot / 0.01);

      if (marginNeeded > this.simBalanceEur * 0.95) {
        const msg = `Margem insuficiente no Simulador (€${marginNeeded.toFixed(2)} necessária vs €${this.simBalanceEur.toFixed(2)} disponível).`;
        this.log('WARN', msg);
        return { ok: false, errorCode: 'NOT_ENOUGH_MONEY', message: msg };
      }

      const positionId = ++this.simNextPositionId;
      const pos: OpenPosition = {
        positionId,
        symbol: req.symbol,
        direction: req.direction,
        lot: safeLot,
        volumeRaw,
        entryPrice: Number(fillPrice.toFixed(spec.digits)),
        currentPrice: Number(fillPrice.toFixed(spec.digits)),
        stopLoss: Number(req.stopLoss.toFixed(spec.digits)),
        takeProfit: Number(req.takeProfit.toFixed(spec.digits)),
        unrealizedPnlEur: 0,
        unrealizedPips: 0,
        openedAt: Date.now(),
        mode: 'simulator',
      };

      this.simPositions = [pos, ...this.simPositions];
      this.handlers.onPositionsUpdate([...this.simPositions]);
      this.log(
        'SUCCESS',
        `[Simulador] Ordem executada #${positionId}: ${req.direction === 'BUY' ? 'COMPRA' : 'VENDA'} ${safeLot.toFixed(2)} ${req.symbol} @ ${pos.entryPrice.toFixed(spec.digits)} (SL ${pos.stopLoss?.toFixed(spec.digits)}, TP ${pos.takeProfit?.toFixed(spec.digits)}).`,
      );

      return {
        ok: true,
        positionId,
        executedPrice: pos.entryPrice,
        message: `Ordem simulada executada (#${positionId}) a ${pos.entryPrice.toFixed(spec.digits)}.`,
      };
    }

    // Real cTrader Open API (Demo / Live)
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.activeAccountId) {
      const msg =
        'Ligação WebSocket à cTrader não está autenticada. Vai a Definições e liga a Conta Demo ou Real.';
      this.log('ERROR', msg);
      return { ok: false, errorCode: 'NOT_CONNECTED', message: msg };
    }

    const brokerSymbolId = this.brokerSymbolIdByName.get(req.symbol.toUpperCase());
    if (!brokerSymbolId) {
      const msg = `O símbolo ${req.symbol} não foi encontrado na lista da tua corretora cTrader.`;
      this.log('ERROR', msg);
      return { ok: false, errorCode: 'SYMBOL_NOT_FOUND', message: msg };
    }

    const relSl = encodeRelativeDistance(req.entryPrice - req.stopLoss);
    const relTp = encodeRelativeDistance(req.takeProfit - req.entryPrice);

    this.log(
      'INFO',
      `A enviar ordem confirmada: ${req.direction === 'BUY' ? 'COMPRA' : 'VENDA'} ${safeLot.toFixed(2)} ${req.symbol} (vol=${volumeRaw}, relSL=${relSl}, relTP=${relTp})...`,
    );

    try {
      const res = await this.sendProtoRequest(
        PROTO_OA_PAYLOAD_TYPE.PROTO_OA_NEW_ORDER_REQ,
        {
          ctidTraderAccountId: this.activeAccountId,
          symbolId: brokerSymbolId,
          orderType: PROTO_OA_ORDER_TYPE.MARKET,
          tradeSide:
            req.direction === 'BUY' ? PROTO_OA_TRADE_SIDE.BUY : PROTO_OA_TRADE_SIDE.SELL,
          volume: volumeRaw,
          relativeStopLoss: relSl,
          relativeTakeProfit: relTp,
          label: 'SignalsAI',
          comment: (req.comment || 'SignalsAI Manual Confirm').slice(0, 80),
        },
        `ProtoOANewOrderReq(${req.symbol} ${req.direction} ${safeLot})`,
      );

      const pos = (res.position as Record<string, unknown>) || {};
      const positionId = Number(pos.positionId || 0);
      const executedPrice = pos.price ? Number(pos.price) : req.entryPrice;

      this.log(
        'SUCCESS',
        `Ordem aceite na cTrader (#${positionId || 'OK'}) · ${req.symbol} @ ${executedPrice}.`,
      );

      // Refresh open positions from broker
      void this.reconcilePositions();

      return {
        ok: true,
        positionId: positionId || undefined,
        executedPrice,
        message: `Ordem executada na cTrader (${this.mode === 'live' ? 'CONTA REAL' : 'DEMO'}) #${positionId || 'OK'}.`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ordem rejeitada pela corretora cTrader.';
      this.log('ERROR', `Envio de ordem falhou: ${msg}`);
      const hint = msg.includes('CH_ACCESS_TOKEN_INVALID') || msg.includes('TRADING')
        ? `${msg} — Verifica se o teu Access Token foi gerado com permissão scope=trading.`
        : msg;
      return { ok: false, message: hint };
    }
  }

  /**
   * Fecha manualmente uma posição aberta (Simulador ou cTrader Demo/Real).
   */
  public async closePosition(positionId: number): Promise<{ ok: boolean; message: string }> {
    if (this.mode === 'simulator') {
      const idx = this.simPositions.findIndex((p) => p.positionId === positionId);
      if (idx === -1) return { ok: false, message: 'Posição não encontrada.' };
      const pos = this.simPositions[idx];
      this.simPositions = this.simPositions.filter((p) => p.positionId !== positionId);
      this.simBalanceEur = Number((this.simBalanceEur + pos.unrealizedPnlEur).toFixed(2));
      this.handlers.onPositionsUpdate([...this.simPositions]);
      this.handlers.onAccountUpdate({
        accountId: '9093108 (Sim)',
        brokerName: 'Fusion Markets cTrader · Simulador',
        currency: 'EUR',
        balance: this.simBalanceEur,
        leverage: this.simLeverage,
        isLive: false,
        mode: 'simulator',
      });
      this.handlers.onPositionClosed?.({
        symbol: pos.symbol,
        direction: pos.direction,
        lot: pos.lot,
        entryPrice: pos.entryPrice,
        exitPrice: pos.currentPrice,
        pnlEur: pos.unrealizedPnlEur,
        pips: pos.unrealizedPips,
        reason: 'MANUAL',
      });
      this.log(
        'SUCCESS',
        `[Simulador] Posição #${positionId} (${pos.symbol}) fechada manualmente: ${pos.unrealizedPnlEur >= 0 ? '+' : ''}€${pos.unrealizedPnlEur.toFixed(2)}.`,
      );
      return { ok: true, message: `Posição #${positionId} fechada.` };
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.activeAccountId) {
      return { ok: false, message: 'WebSocket não ligado.' };
    }

    const existing = this.simPositions.find((p) => p.positionId === positionId);
    if (!existing) {
      return { ok: false, message: 'Volume da posição não encontrado.' };
    }

    try {
      await this.sendProtoRequest(
        PROTO_OA_PAYLOAD_TYPE.PROTO_OA_CLOSE_POSITION_REQ,
        {
          ctidTraderAccountId: this.activeAccountId,
          positionId,
          volume: existing.volumeRaw,
        },
        `ProtoOAClosePositionReq(#${positionId})`,
      );
      this.log('SUCCESS', `Pedido de fecho enviado para posição #${positionId}.`);
      void this.reconcilePositions();
      return { ok: true, message: `Posição #${positionId} fechada na cTrader.` };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao fechar posição.';
      this.log('ERROR', msg);
      return { ok: false, message: msg };
    }
  }

  public async reconcilePositions() {
    if (this.mode === 'simulator') {
      this.handlers.onPositionsUpdate([...this.simPositions]);
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.activeAccountId) return;

    try {
      const res = await this.sendProtoRequest(
        PROTO_OA_PAYLOAD_TYPE.PROTO_OA_RECONCILE_REQ,
        { ctidTraderAccountId: this.activeAccountId },
        'ProtoOAReconcileReq',
      );
      const rawPositions = (res.position as Array<Record<string, unknown>>) || [];
      const mapped: OpenPosition[] = rawPositions.map((p) => {
        const td = (p.tradeData as Record<string, unknown>) || {};
        const symId = Number(td.symbolId || 0);
        const symbol = this.symbolNameByBrokerId.get(symId) || `SYM#${symId}`;
        const spec = SYMBOL_SPEC_MAP[symbol] || DEFAULT_SYMBOLS[0];
        const volumeRaw = Number(td.volume || 100_000);
        const lot = Number((volumeRaw / (spec.contractSize * 100)).toFixed(2));
        const direction: Direction = Number(td.tradeSide) === 2 ? 'SELL' : 'BUY';
        const entryPrice = Number(p.price || spec.basePrice);
        const quote = this.latestQuotes.get(symbol);
        const currentPrice =
          direction === 'BUY' ? quote?.bid ?? entryPrice : quote?.ask ?? entryPrice;
        const diffPips =
          ((direction === 'BUY' ? currentPrice - entryPrice : entryPrice - currentPrice) /
            spec.pipSize);
        const pnlEur = diffPips * spec.pipValuePerMicroLotEur * (lot / 0.01);

        return {
          positionId: Number(p.positionId || 0),
          symbol,
          direction,
          lot,
          volumeRaw,
          entryPrice: Number(entryPrice.toFixed(spec.digits)),
          currentPrice: Number(currentPrice.toFixed(spec.digits)),
          stopLoss: p.stopLoss ? Number(p.stopLoss) : undefined,
          takeProfit: p.takeProfit ? Number(p.takeProfit) : undefined,
          unrealizedPnlEur: Number(pnlEur.toFixed(2)),
          unrealizedPips: Number(diffPips.toFixed(1)),
          openedAt: Number(td.openTimestamp || Date.now()),
          mode: this.mode,
        };
      });
      this.simPositions = mapped;
      this.handlers.onPositionsUpdate(mapped);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar posições.';
      this.log('WARN', msg);
    }
  }

  public async testConnection(
    mode: ConnectionMode,
    credentials: CTraderCredentials,
    fallbackBalanceEur = 10,
    fallbackLeverage = 500,
  ): Promise<{ ok: boolean; summary: string }> {
    this.log('INFO', `A iniciar teste de diagnóstico no modo "${mode.toUpperCase()}"...`);

    if (mode === 'simulator') {
      this.startSimulator(fallbackBalanceEur, fallbackLeverage);
      this.log('SUCCESS', 'Simulador ao vivo operacional: execução simulada e feed Bid/Ask ativos.');
      return { ok: true, summary: 'Simulador ligado com execução de ordens de teste pronta.' };
    }

    if (!credentials.clientId.trim() || !credentials.clientSecret.trim()) {
      const msg = 'Client ID ou Client Secret em falta nas Definições.';
      this.log('ERROR', msg);
      return { ok: false, summary: msg };
    }

    if (!credentials.accessToken.trim()) {
      const msg = 'Access Token em falta. Cola um Access Token válido (scope=trading).';
      this.log('ERROR', msg);
      return { ok: false, summary: msg };
    }

    this.connect(mode, credentials, fallbackBalanceEur, fallbackLeverage);
    return {
      ok: true,
      summary: `Ligação WebSocket iniciada para ${CTRADER_ENDPOINTS[mode]}. Consulta o log abaixo.`,
    };
  }

  public async refreshAccessToken(credentials: CTraderCredentials): Promise<{
    ok: boolean;
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
    error?: string;
    corsBlocked?: boolean;
  }> {
    if (!credentials.clientId.trim() || !credentials.clientSecret.trim() || !credentials.refreshToken.trim()) {
      return {
        ok: false,
        error: 'Preenche Client ID, Client Secret e Refresh Token para renovar.',
      };
    }

    this.log(
      'INFO',
      `A renovar Access Token (Client ${redactSecret(credentials.clientId)}, Refresh ${redactSecret(credentials.refreshToken)})...`,
    );

    if (credentials.useServerRefreshProxy) {
      try {
        const res = await fetch('/api/ctrader/refresh-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: credentials.clientId.trim(),
            clientSecret: credentials.clientSecret.trim(),
            refreshToken: credentials.refreshToken.trim(),
          }),
        });
        const data = (await res.json()) as Record<string, unknown>;
        if (!res.ok || !data.accessToken) {
          const errMsg = String(data.error || 'Falha ao renovar token via servidor.');
          this.log('ERROR', errMsg);
          return { ok: false, error: errMsg };
        }
        this.log('SUCCESS', `Access Token renovado (${redactSecret(String(data.accessToken))}).`);
        return {
          ok: true,
          accessToken: String(data.accessToken),
          refreshToken: data.refreshToken ? String(data.refreshToken) : credentials.refreshToken,
          expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : undefined,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Erro ao contactar proxy local.';
        this.log('ERROR', msg);
        return { ok: false, error: msg };
      }
    }

    try {
      const url = new URL(CTRADER_TOKEN_ENDPOINT);
      url.searchParams.set('grant_type', 'refresh_token');
      url.searchParams.set('refresh_token', credentials.refreshToken.trim());
      url.searchParams.set('client_id', credentials.clientId.trim());
      url.searchParams.set('client_secret', credentials.clientSecret.trim());

      const res = await fetch(url.toString(), { method: 'GET' });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok || !data.accessToken) {
        const errMsg = String(data.description || data.errorCode || 'Resposta inválida da cTrader.');
        this.log('ERROR', errMsg);
        return { ok: false, error: errMsg };
      }

      this.log('SUCCESS', `Access Token renovado diretamente (${redactSecret(String(data.accessToken))}).`);
      return {
        ok: true,
        accessToken: String(data.accessToken),
        refreshToken: data.refreshToken ? String(data.refreshToken) : credentials.refreshToken,
        expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : undefined,
      };
    } catch {
      const msg =
        'Pedido bloqueado por CORS no browser. Ativa o proxy local no preview ou usa o APK Android nativo (CapacitorHttp sem CORS).';
      this.log('WARN', msg);
      return { ok: false, error: msg, corsBlocked: true };
    }
  }

  public async exchangeAuthorizationCode(
    credentials: CTraderCredentials,
    rawCodeOrUrl: string,
    redirectUri = 'https://openapi.ctrader.com/apps/auth',
  ): Promise<{
    ok: boolean;
    accessToken?: string;
    refreshToken?: string;
    expiresIn?: number;
    error?: string;
  }> {
    if (!credentials.clientId.trim() || !credentials.clientSecret.trim()) {
      return {
        ok: false,
        error: 'Preenche primeiro o Client ID e o Client Secret.',
      };
    }

    let extractedCode = rawCodeOrUrl.trim();
    if (extractedCode.includes('code=')) {
      try {
        const parsed = new URL(extractedCode);
        extractedCode = parsed.searchParams.get('code') || extractedCode;
      } catch {
        const match = extractedCode.match(/[?&]code=([^&\s]+)/);
        if (match?.[1]) extractedCode = decodeURIComponent(match[1]);
      }
    }

    if (!extractedCode) {
      return { ok: false, error: 'Cola o código OAuth (ou o URL de retorno completo).' };
    }

    this.log(
      'INFO',
      `A trocar código OAuth por Access Token (Client ${redactSecret(credentials.clientId)})...`,
    );

    if (credentials.useServerRefreshProxy) {
      try {
        const res = await fetch('/api/ctrader/exchange-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: credentials.clientId.trim(),
            clientSecret: credentials.clientSecret.trim(),
            code: extractedCode,
            redirectUri,
          }),
        });
        const data = (await res.json()) as Record<string, unknown>;
        if (!res.ok || !data.accessToken) {
          const errMsg = String(data.error || 'Falha ao trocar código OAuth via servidor.');
          this.log('ERROR', errMsg);
          return { ok: false, error: errMsg };
        }
        this.log(
          'SUCCESS',
          `Access Token e Refresh Token obtidos (${redactSecret(String(data.accessToken))}).`,
        );
        return {
          ok: true,
          accessToken: String(data.accessToken),
          refreshToken: data.refreshToken ? String(data.refreshToken) : '',
          expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : undefined,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Erro ao contactar proxy local.';
        this.log('ERROR', msg);
        return { ok: false, error: msg };
      }
    }

    try {
      const url = new URL(CTRADER_TOKEN_ENDPOINT);
      url.searchParams.set('grant_type', 'authorization_code');
      url.searchParams.set('code', extractedCode);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('client_id', credentials.clientId.trim());
      url.searchParams.set('client_secret', credentials.clientSecret.trim());

      const res = await fetch(url.toString(), { method: 'GET' });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok || !data.accessToken) {
        const errMsg = String(
          data.description || data.errorCode || 'Código OAuth inválido ou expirado.',
        );
        this.log('ERROR', errMsg);
        return { ok: false, error: errMsg };
      }

      this.log(
        'SUCCESS',
        `Access Token obtido diretamente (${redactSecret(String(data.accessToken))}).`,
      );
      return {
        ok: true,
        accessToken: String(data.accessToken),
        refreshToken: data.refreshToken ? String(data.refreshToken) : '',
        expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : undefined,
      };
    } catch {
      const msg =
        'Bloqueado por CORS no browser. Mantém o proxy local ativo no preview ou usa no APK Android.';
      this.log('WARN', msg);
      return { ok: false, error: msg };
    }
  }

  private log(level: DiagnosticLogEntry['level'], message: string) {
    this.handlers.onLog(makeLog(level, message));
  }

  // ==================== SIMULATOR MODE ====================

  private startSimulator(balanceEur: number, leverage: number) {
    this.handlers.onStatusChange('connecting');
    this.log('INFO', 'A inicializar Simulador Quantitativo (com execução simulada por confirmação)...');

    this.simBalanceEur = balanceEur;
    this.simLeverage = leverage;
    this.simStates.clear();
    DEFAULT_SYMBOLS.forEach((spec, idx) => {
      const state = buildRealisticSimulatedCandles(spec, idx);
      this.simStates.set(spec.symbol, state);
    });

    this.handlers.onAccountUpdate({
      accountId: '9093108 (Sim)',
      brokerName: 'Fusion Markets cTrader · Simulador',
      currency: 'EUR',
      balance: balanceEur,
      leverage,
      isLive: false,
      mode: 'simulator',
    });

    for (const [symbol, state] of this.simStates.entries()) {
      this.handlers.onCandlesUpdate(symbol, 'H1', [...state.h1]);
      this.handlers.onCandlesUpdate(symbol, 'M15', [...state.m15]);
      this.handlers.onCandlesUpdate(symbol, 'M5', [...state.m5]);
      this.emitSimQuote(state);
    }
    this.handlers.onPositionsUpdate([...this.simPositions]);

    this.handlers.onStatusChange('connected');
    this.log('SUCCESS', 'Simulador ligado · Pronto para testar sinais e envio manual de ordens.');

    let tickCount = 0;
    this.simTimer = setInterval(() => {
      tickCount += 1;
      for (const state of this.simStates.values()) {
        const pip = state.spec.pipSize;
        const microMove =
          (Math.sin(tickCount * 0.45 + state.phaseOffset) * 0.35 +
            (Math.random() - 0.49) * 0.9) *
          (state.spec.category === 'Forex' ? 1.2 : 2.2) *
          pip;

        state.price = Number((state.price + microMove).toFixed(state.spec.digits));
        state.dailyHigh = Math.max(state.dailyHigh, state.price);
        state.dailyLow = Math.min(state.dailyLow, state.price);

        const spreadJitter = (Math.random() - 0.42) * state.spec.typicalSpreadPips * 0.45;
        state.spreadPips = Number(
          Math.max(0.1, state.spec.typicalSpreadPips + spreadJitter).toFixed(1),
        );

        const updateLast = (arr: Candle[]) => {
          const last = arr[arr.length - 1];
          if (!last) return;
          last.close = state.price;
          if (state.price > last.high) last.high = state.price;
          if (state.price < last.low) last.low = state.price;
          last.volume += Math.round(1 + Math.random() * 6);
        };
        updateLast(state.m5);
        updateLast(state.m15);
        updateLast(state.h1);

        if (tickCount % 3 === 0) {
          state.sparkline = [...state.sparkline.slice(1), state.price];
        }

        this.emitSimQuote(state);
        if (tickCount % 5 === 0) {
          this.handlers.onCandlesUpdate(state.spec.symbol, 'M5', [...state.m5]);
        }
      }

      if (this.simPositions.length > 0) {
        this.updateSimPositions();
      }
    }, 1500);
  }

  private updateSimPositions() {
    const remaining: OpenPosition[] = [];
    let balanceChanged = false;

    for (const pos of this.simPositions) {
      const spec = SYMBOL_SPEC_MAP[pos.symbol];
      const quote = this.latestQuotes.get(pos.symbol);
      if (!spec || !quote) {
        remaining.push(pos);
        continue;
      }

      const exitMark = pos.direction === 'BUY' ? quote.bid : quote.ask;
      const diffPips =
        (pos.direction === 'BUY' ? exitMark - pos.entryPrice : pos.entryPrice - exitMark) /
        spec.pipSize;
      const pnlEur = diffPips * spec.pipValuePerMicroLotEur * (pos.lot / 0.01);

      const hitSl =
        pos.stopLoss !== undefined &&
        ((pos.direction === 'BUY' && exitMark <= pos.stopLoss) ||
          (pos.direction === 'SELL' && exitMark >= pos.stopLoss));
      const hitTp =
        pos.takeProfit !== undefined &&
        ((pos.direction === 'BUY' && exitMark >= pos.takeProfit) ||
          (pos.direction === 'SELL' && exitMark <= pos.takeProfit));

      if (hitSl || hitTp) {
        const finalPnl = Number(pnlEur.toFixed(2));
        const finalPips = Number(diffPips.toFixed(1));
        this.simBalanceEur = Number((this.simBalanceEur + finalPnl).toFixed(2));
        balanceChanged = true;
        this.log(
          hitTp ? 'SUCCESS' : 'WARN',
          `[Simulador] ${hitTp ? 'Take Profit' : 'Stop Loss'} atingido em #${pos.positionId} (${pos.symbol}): ${finalPnl >= 0 ? '+' : ''}€${finalPnl.toFixed(2)}.`,
        );
        this.handlers.onPositionClosed?.({
          symbol: pos.symbol,
          direction: pos.direction,
          lot: pos.lot,
          entryPrice: pos.entryPrice,
          exitPrice: Number(exitMark.toFixed(spec.digits)),
          pnlEur: finalPnl,
          pips: finalPips,
          reason: hitTp ? 'TAKE_PROFIT' : 'STOP_LOSS',
        });
      } else {
        remaining.push({
          ...pos,
          currentPrice: Number(exitMark.toFixed(spec.digits)),
          unrealizedPips: Number(diffPips.toFixed(1)),
          unrealizedPnlEur: Number(pnlEur.toFixed(2)),
        });
      }
    }

    this.simPositions = remaining;
    this.handlers.onPositionsUpdate([...this.simPositions]);

    if (balanceChanged) {
      this.handlers.onAccountUpdate({
        accountId: '9093108 (Sim)',
        brokerName: 'Fusion Markets cTrader · Simulador',
        currency: 'EUR',
        balance: this.simBalanceEur,
        leverage: this.simLeverage,
        isLive: false,
        mode: 'simulator',
      });
    }
  }

  private emitSimQuote(state: SimSymbolState) {
    const halfSpread = (state.spreadPips * state.spec.pipSize) / 2;
    const bid = Number((state.price - halfSpread).toFixed(state.spec.digits));
    const ask = Number((state.price + halfSpread).toFixed(state.spec.digits));
    const changePips = Number(((state.price - state.openDay) / state.spec.pipSize).toFixed(1));
    const changePct = Number((((state.price - state.openDay) / state.openDay) * 100).toFixed(2));

    this.latestQuotes.set(state.spec.symbol, { bid, ask });
    this.handlers.onQuoteUpdate({
      symbol: state.spec.symbol,
      symbolId: state.spec.symbolId,
      bid,
      ask,
      spreadPips: state.spreadPips,
      dailyHigh: state.dailyHigh,
      dailyLow: state.dailyLow,
      dailyChangePct: changePct,
      dailyChangePips: changePips,
      updatedAt: Date.now(),
      sparkline: state.sparkline,
    });
  }

  // ==================== REAL CTRADER OPEN API WEBSOCKET ====================

  private connectRealWebSocket(
    mode: Exclude<ConnectionMode, 'simulator'>,
    credentials: CTraderCredentials,
  ) {
    const endpoint = CTRADER_ENDPOINTS[mode];
    this.handlers.onStatusChange(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    this.log('INFO', `A ligar WebSocket ProtoOA (${mode.toUpperCase()}) → ${endpoint}`);

    if (!credentials.clientId.trim() || !credentials.clientSecret.trim() || !credentials.accessToken.trim()) {
      this.handlers.onStatusChange('error');
      this.log('ERROR', 'Credenciais incompletas: verifica Client ID, Client Secret e Access Token.');
      return;
    }

    try {
      const ws = new WebSocket(endpoint);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.handlers.onStatusChange('authenticating');
        this.log('SUCCESS', `WebSocket aberto em ${endpoint}. A autenticar aplicação...`);
        this.startHeartbeat();
        void this.runProtoHandshake(mode, credentials);
      };

      ws.onmessage = (event) => {
        this.handleWsMessage(String(event.data));
      };

      ws.onerror = () => {
        this.log('ERROR', `Erro na ligação WebSocket com ${endpoint}.`);
      };

      ws.onclose = (event) => {
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        this.log('WARN', `WebSocket encerrado (código ${event.code}).`);
        if (!this.manualDisconnect) {
          this.scheduleReconnect(mode, credentials);
        }
      };
    } catch (err: unknown) {
      this.handlers.onStatusChange('error');
      const msg = err instanceof Error ? err.message : 'Falha ao abrir WebSocket.';
      this.log('ERROR', msg);
    }
  }

  private scheduleReconnect(
    mode: Exclude<ConnectionMode, 'simulator'>,
    credentials: CTraderCredentials,
  ) {
    this.reconnectAttempt += 1;
    const delayMs = Math.min(30_000, 2000 * Math.pow(2, this.reconnectAttempt - 1));
    this.handlers.onStatusChange('reconnecting');
    this.log('WARN', `Reconexão automática #${this.reconnectAttempt} dentro de ${Math.round(delayMs / 1000)}s...`);
    this.reconnectTimer = setTimeout(() => {
      if (!this.manualDisconnect) {
        this.connectRealWebSocket(mode, credentials);
      }
    }, delayMs);
  }

  private startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            clientMsgId: `hb-${Date.now()}`,
            payloadType: PROTO_OA_PAYLOAD_TYPE.HEARTBEAT_EVENT,
            payload: {},
          }),
        );
      }
    }, CTRADER_HEARTBEAT_INTERVAL_MS);
  }

  private sendProtoRequest(
    payloadType: number,
    payload: Record<string, unknown>,
    label: string,
    timeoutMs = 15_000,
  ): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('WebSocket não está aberto.'));
        return;
      }

      const clientMsgId = `sai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const timer = setTimeout(() => {
        this.pendingRequests.delete(clientMsgId);
        reject(new Error(`Timeout na mensagem ${label} (${payloadType}).`));
      }, timeoutMs);

      this.pendingRequests.set(clientMsgId, { resolve, reject, timer });
      this.log('PROTO', `→ ${label} [type=${payloadType}, id=${clientMsgId}]`);

      this.ws.send(
        JSON.stringify({
          clientMsgId,
          payloadType,
          payload,
        }),
      );
    });
  }

  private handleWsMessage(raw: string) {
    try {
      const msg = JSON.parse(raw) as {
        clientMsgId?: string;
        payloadType: number;
        payload?: Record<string, unknown>;
      };

      if (msg.payloadType === PROTO_OA_PAYLOAD_TYPE.HEARTBEAT_EVENT) {
        return;
      }

      if (msg.payloadType === PROTO_OA_PAYLOAD_TYPE.PROTO_OA_SPOT_EVENT && msg.payload) {
        this.handleSpotEvent(msg.payload);
        return;
      }

      if (msg.clientMsgId && this.pendingRequests.has(msg.clientMsgId)) {
        const pending = this.pendingRequests.get(msg.clientMsgId)!;
        clearTimeout(pending.timer);
        this.pendingRequests.delete(msg.clientMsgId);

        if (
          msg.payloadType === PROTO_OA_PAYLOAD_TYPE.PROTO_OA_ERROR_RES ||
          msg.payloadType === PROTO_OA_PAYLOAD_TYPE.PROTO_OA_ORDER_ERROR_EVENT
        ) {
          const code = String(msg.payload?.errorCode || 'ORDER_ERROR');
          const desc = String(msg.payload?.description || 'Erro devolvido pela cTrader Open API.');
          pending.reject(new Error(`${code}: ${desc}`));
          return;
        }

        pending.resolve(msg.payload ?? {});
        return;
      }

      // Unsolicited execution events from broker
      if (msg.payloadType === PROTO_OA_PAYLOAD_TYPE.PROTO_OA_EXECUTION_EVENT && msg.payload) {
        const execType = String(msg.payload.executionType || 'EVENT');
        this.log('PROTO', `← ProtoOAExecutionEvent (${execType})`);
        void this.reconcilePositions();
      }
    } catch {
      this.log('WARN', 'Mensagem JSON não reconhecida recebida do WebSocket.');
    }
  }

  private async runProtoHandshake(
    mode: Exclude<ConnectionMode, 'simulator'>,
    credentials: CTraderCredentials,
  ) {
    try {
      this.log(
        'INFO',
        `1/6 ProtoOAApplicationAuthReq (Client ${redactSecret(credentials.clientId)}, Secret ${redactSecret(credentials.clientSecret)})`,
      );
      await this.sendProtoRequest(
        PROTO_OA_PAYLOAD_TYPE.PROTO_OA_APPLICATION_AUTH_REQ,
        {
          clientId: credentials.clientId.trim(),
          clientSecret: credentials.clientSecret.trim(),
        },
        'ProtoOAApplicationAuthReq',
      );
      this.log('SUCCESS', 'Aplicação autenticada na cTrader Open API.');

      this.log(
        'INFO',
        `2/6 ProtoOAGetAccountListByAccessTokenReq (Token ${redactSecret(credentials.accessToken)})`,
      );
      const acctListRes = await this.sendProtoRequest(
        PROTO_OA_PAYLOAD_TYPE.PROTO_OA_GET_ACCOUNTS_BY_ACCESS_TOKEN_REQ,
        { accessToken: credentials.accessToken.trim() },
        'ProtoOAGetAccountListByAccessTokenReq',
      );

      const accounts = (acctListRes.ctidTraderAccount as Array<Record<string, unknown>>) || [];
      if (accounts.length === 0) {
        throw new Error('Nenhuma conta encontrada para este Access Token.');
      }

      const wantLive = mode === 'live';
      const preferredId = credentials.preferredAccountId.trim();
      const chosen =
        accounts.find(
          (a) =>
            preferredId &&
            (String(a.ctidTraderAccountId) === preferredId || String(a.traderLogin) === preferredId),
        ) ||
        accounts.find((a) => Boolean(a.isLive) === wantLive) ||
        accounts[0];

      const ctidTraderAccountId = Number(chosen.ctidTraderAccountId);
      this.activeAccountId = ctidTraderAccountId;

      this.log(
        'SUCCESS',
        `Conta selecionada: ID ${ctidTraderAccountId} (${chosen.isLive ? 'REAL' : 'DEMO'}, Login ${String(chosen.traderLogin || ctidTraderAccountId)}).`,
      );

      this.log('INFO', `3/6 ProtoOAAccountAuthReq (conta ${ctidTraderAccountId})...`);
      await this.sendProtoRequest(
        PROTO_OA_PAYLOAD_TYPE.PROTO_OA_ACCOUNT_AUTH_REQ,
        {
          ctidTraderAccountId,
          accessToken: credentials.accessToken.trim(),
        },
        'ProtoOAAccountAuthReq',
      );
      this.log('SUCCESS', 'Conta autenticada. Execução de ordens apenas sob confirmação manual.');

      this.log('INFO', '4/6 A ler saldo (ProtoOATraderReq) e símbolos (ProtoOASymbolsListReq)...');
      const [traderRes, symbolsRes] = await Promise.all([
        this.sendProtoRequest(
          PROTO_OA_PAYLOAD_TYPE.PROTO_OA_TRADER_REQ,
          { ctidTraderAccountId },
          'ProtoOATraderReq',
        ),
        this.sendProtoRequest(
          PROTO_OA_PAYLOAD_TYPE.PROTO_OA_SYMBOLS_LIST_REQ,
          { ctidTraderAccountId, includeArchivedSymbols: false },
          'ProtoOASymbolsListReq',
        ),
      ]);

      const trader = (traderRes.trader as Record<string, unknown>) || {};
      const moneyDigits = Number(trader.moneyDigits ?? 2);
      const rawBalance = Number(trader.balance ?? 0);
      const balance = Number((rawBalance / Math.pow(10, moneyDigits)).toFixed(2));
      const leverageInCents = Number(trader.leverageInCents ?? 3000);
      const leverage = Math.max(1, Math.round(leverageInCents / 100));

      this.handlers.onAccountUpdate({
        accountId: String(trader.traderLogin || ctidTraderAccountId),
        brokerName: `cTrader Open API (${chosen.isLive ? 'Conta Real' : 'Conta Demo'})`,
        currency: 'EUR',
        balance,
        leverage,
        isLive: Boolean(chosen.isLive),
        mode,
      });

      this.log('SUCCESS', `Saldo lido: €${balance.toFixed(2)} · Alavancagem 1:${leverage}.`);

      const lightSymbols = (symbolsRes.symbol as Array<Record<string, unknown>>) || [];
      this.brokerSymbolIdByName.clear();
      this.symbolNameByBrokerId.clear();

      for (const s of lightSymbols) {
        const name = String(s.symbolName || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const id = Number(s.symbolId);
        if (name && id) {
          this.brokerSymbolIdByName.set(name, id);
          this.symbolNameByBrokerId.set(id, name);
        }
      }

      const matchedIds: number[] = [];
      for (const watched of this.watchedSymbols) {
        const foundId = this.brokerSymbolIdByName.get(watched.toUpperCase());
        if (foundId) matchedIds.push(foundId);
      }

      this.log(
        'INFO',
        `5/6 ${matchedIds.length} símbolos correspondidos. A carregar velas H1/M15/M5 e posições abertas...`,
      );

      for (const symId of matchedIds.slice(0, 6)) {
        const symName = this.symbolNameByBrokerId.get(symId);
        if (!symName) continue;
        await this.fetchSymbolTrendbars(ctidTraderAccountId, symId, symName);
      }

      await this.reconcilePositions();

      if (matchedIds.length > 0) {
        this.log('INFO', `6/6 ProtoOASubscribeSpotsReq para ${matchedIds.length} ativos...`);
        await this.sendProtoRequest(
          PROTO_OA_PAYLOAD_TYPE.PROTO_OA_SUBSCRIBE_SPOTS_REQ,
          {
            ctidTraderAccountId,
            symbolId: matchedIds,
            subscribeToSpotTimestamp: true,
          },
          'ProtoOASubscribeSpotsReq',
        );
      }

      this.handlers.onStatusChange('connected');
      this.log('SUCCESS', 'cTrader Open API ligada · Pronta para receber ordens confirmadas.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro durante autenticação ProtoOA.';
      this.handlers.onStatusChange('error');
      this.log('ERROR', msg);
    }
  }

  private async fetchSymbolTrendbars(
    ctidTraderAccountId: number,
    symbolId: number,
    symbolName: string,
  ) {
    const spec = SYMBOL_SPEC_MAP[symbolName] || DEFAULT_SYMBOLS[0];
    const now = Date.now();
    const configs: Array<{ tf: Timeframe; lookbackMs: number; count: number }> = [
      { tf: 'H1', lookbackMs: 240 * 60 * 60 * 1000, count: 230 },
      { tf: 'M15', lookbackMs: 100 * 15 * 60 * 1000, count: 95 },
      { tf: 'M5', lookbackMs: 90 * 5 * 60 * 1000, count: 85 },
    ];

    for (const cfg of configs) {
      try {
        const res = await this.sendProtoRequest(
          PROTO_OA_PAYLOAD_TYPE.PROTO_OA_GET_TRENDBARS_REQ,
          {
            ctidTraderAccountId,
            symbolId,
            period: PROTO_OA_TRENDBAR_PERIOD[cfg.tf],
            fromTimestamp: now - cfg.lookbackMs,
            toTimestamp: now,
            count: cfg.count,
          },
          `ProtoOAGetTrendbarsReq(${symbolName} ${cfg.tf})`,
        );

        const bars = (res.trendbar as Array<Record<string, unknown>>) || [];
        const decoded: Candle[] = bars
          .map((b) => {
            const lowRaw = Number(b.low ?? 0);
            const deltaOpen = Number(b.deltaOpen ?? 0);
            const deltaHigh = Number(b.deltaHigh ?? 0);
            const deltaClose = Number(b.deltaClose ?? 0);
            const utcMin = Number(b.utcTimestampInMinutes ?? 0);
            return {
              timestamp: utcMin * 60_000,
              low: decodeProtoPrice(lowRaw, spec.digits),
              open: decodeProtoPrice(lowRaw + deltaOpen, spec.digits),
              high: decodeProtoPrice(lowRaw + deltaHigh, spec.digits),
              close: decodeProtoPrice(lowRaw + deltaClose, spec.digits),
              volume: Number(b.volume ?? 0),
            };
          })
          .filter((c) => c.timestamp > 0 && c.close > 0)
          .sort((a, b) => a.timestamp - b.timestamp);

        if (decoded.length > 0) {
          this.handlers.onCandlesUpdate(symbolName, cfg.tf, decoded);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Erro ao ler velas.';
        this.log('WARN', `Velas ${symbolName} ${cfg.tf}: ${msg}`);
      }
    }
  }

  private handleSpotEvent(payload: Record<string, unknown>) {
    const symbolId = Number(payload.symbolId);
    const symbolName = this.symbolNameByBrokerId.get(symbolId);
    if (!symbolName) return;

    const spec = SYMBOL_SPEC_MAP[symbolName] || DEFAULT_SYMBOLS[0];
    const rawBid = payload.bid !== undefined ? Number(payload.bid) : null;
    const rawAsk = payload.ask !== undefined ? Number(payload.ask) : null;
    if (rawBid === null && rawAsk === null) return;

    const bid = rawBid !== null ? decodeProtoPrice(rawBid, spec.digits) : decodeProtoPrice(rawAsk!, spec.digits);
    const ask = rawAsk !== null ? decodeProtoPrice(rawAsk, spec.digits) : bid;
    const spreadPips = Number((Math.max(0, ask - bid) / spec.pipSize).toFixed(1));

    this.latestQuotes.set(symbolName, { bid, ask });
    this.handlers.onQuoteUpdate({
      symbol: symbolName,
      symbolId,
      bid,
      ask,
      spreadPips,
      dailyHigh: Math.max(bid, ask),
      dailyLow: Math.min(bid, ask),
      dailyChangePct: 0,
      dailyChangePips: 0,
      updatedAt: Date.now(),
      sparkline: [bid, ask],
    });
  }
}
