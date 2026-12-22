import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Minus,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { SYMBOL_SPEC_MAP } from '../config/ctraderProtocol';
import type {
  AIExplanation,
  Candle,
  ConnectionMode,
  OrderExecutionRequest,
  OrderExecutionResult,
  Timeframe,
  TradingSignal,
} from '../types/trading';
import { CandlestickChart } from './CandlestickChart';

interface SignalDetailModalProps {
  signal: TradingSignal;
  mode: ConnectionMode;
  candlesByTf: Partial<Record<Timeframe, Candle[]>>;
  aiEnabled: boolean;
  scannerPaused: boolean;
  onClose: () => void;
  onExecuteOrder: (req: OrderExecutionRequest) => Promise<OrderExecutionResult>;
  onSaveAiExplanation: (signalId: string, explanation: AIExplanation) => void;
}

export const SignalDetailModal: React.FC<SignalDetailModalProps> = ({
  signal,
  mode,
  candlesByTf,
  aiEnabled,
  scannerPaused,
  onClose,
  onExecuteOrder,
  onSaveAiExplanation,
}) => {
  const spec = SYMBOL_SPEC_MAP[signal.symbol];
  const digits = spec?.digits ?? 5;
  const minLot = spec?.minLot ?? 0.01;
  const lotStep = spec?.lotStep ?? 0.01;

  const [chartTf, setChartTf] = useState<Timeframe>('M15');
  const [selectedLot, setSelectedLot] = useState<number>(signal.risk.suggestedLot);
  const [selectedTp, setSelectedTp] = useState<'TP1' | 'TP2'>('TP1');
  const [confirmStep, setConfirmStep] = useState(false);
  const [sending, setSending] = useState(false);
  const [execResult, setExecResult] = useState<OrderExecutionResult | null>(null);

  useEffect(() => {
    setSelectedLot(signal.risk.suggestedLot);
    setConfirmStep(false);
    setExecResult(null);
  }, [signal.symbol, signal.risk.suggestedLot]);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [localAi, setLocalAi] = useState<AIExplanation | null>(signal.aiExplanation ?? null);

  const isBuy = signal.direction === 'BUY';
  const chosenTpPrice = selectedTp === 'TP1' ? signal.takeProfit1 : signal.takeProfit2;
  const chosenTpPips = selectedTp === 'TP1' ? signal.risk.tp1Pips : signal.risk.tp2Pips;

  const dynamicRisk = useMemo(() => {
    const pipValueMicro = spec?.pipValuePerMicroLotEur ?? 0.092;
    const pipValueEur = pipValueMicro * (selectedLot / 0.01);
    const riskEur = Number((signal.risk.stopLossPips * pipValueEur).toFixed(2));
    const rewardEur = Number((chosenTpPips * pipValueEur).toFixed(2));
    const marginEur = Number(
      (
        (spec?.marginRequiredPerMicroLotAt30Eur ?? 33) *
        (30 / Math.max(1, signal.risk.leverage)) *
        (selectedLot / 0.01)
      ).toFixed(2),
    );
    const marginOk = marginEur <= signal.risk.accountBalanceEur * 0.9;
    return { riskEur, rewardEur, marginEur, marginOk };
  }, [spec, selectedLot, signal.risk, chosenTpPips]);

  const adjustLot = (delta: number) => {
    setSelectedLot((prev) => {
      const next = Math.max(minLot, Math.min(5, Number((prev + delta).toFixed(2))));
      return next;
    });
    setConfirmStep(false);
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore
    }
  };

  const handleConfirmSend = async () => {
    setSending(true);
    setExecResult(null);
    const result = await onExecuteOrder({
      symbol: signal.symbol,
      direction: signal.direction,
      lot: selectedLot,
      entryPrice: signal.entryPrice,
      stopLoss: signal.stopLoss,
      takeProfit: chosenTpPrice,
      comment: `SignalsAI ${signal.confluenceScore}/100 ${selectedTp}`,
    });
    setSending(false);
    setConfirmStep(false);
    setExecResult(result);
  };

  const handleRequestAi = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/explain-signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signal: {
            symbol: signal.symbol,
            direction: signal.direction,
            confluenceScore: signal.confluenceScore,
            entryPrice: signal.entryPrice,
            stopLoss: signal.stopLoss,
            takeProfit1: signal.takeProfit1,
            takeProfit2: signal.takeProfit2,
            riskRewardRatio: signal.riskRewardRatio,
            stopLossPips: signal.risk.stopLossPips,
            spreadPips: signal.spreadPips,
            spreadToSlPct: signal.spreadToSlPct,
            suggestedLot: selectedLot,
            estimatedRiskEur: dynamicRisk.riskEur,
            accountBalanceEur: signal.risk.accountBalanceEur,
            sessionName: signal.quality.sessionName,
            h1Analysis: signal.h1.summary,
            m15Analysis: signal.m15.summary,
            m5Analysis: signal.m5.summary,
            blockedReasons: signal.blockedReasons,
          },
        }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(String(data.error || 'Erro ao obter explicação IA.'));
      }
      const explanation: AIExplanation = {
        qualityRating: String(data.qualityRating || 'Moderada'),
        technicalSummary: String(data.technicalSummary || ''),
        riskChecklist: String(data.riskChecklist || ''),
        generatedAt: Date.now(),
      };
      setLocalAi(explanation);
      onSaveAiExplanation(signal.id, explanation);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Falha ao contactar serviço Gemini.');
    } finally {
      setAiLoading(false);
    }
  };

  const modeBadge =
    mode === 'live'
      ? 'CONTA REAL cTrader'
      : mode === 'demo'
        ? 'CONTA DEMO cTrader'
        : 'SIMULADOR AO VIVO';

  const fullSummaryText = [
    `SignalsAI · ${signal.symbol} · ${isBuy ? 'COMPRA' : 'VENDA'} · ${selectedLot.toFixed(2)} lote`,
    `Entrada: ${signal.entryPrice.toFixed(digits)}`,
    `Stop Loss: ${signal.stopLoss.toFixed(digits)} (${signal.risk.stopLossPips} pips)`,
    `Take Profit (${selectedTp}): ${chosenTpPrice.toFixed(digits)}`,
    `Risco est.: -€${dynamicRisk.riskEur.toFixed(2)} · Ganho est.: +€${dynamicRisk.rewardEur.toFixed(2)}`,
  ].join('\n');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signal-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[93dvh] flex flex-col rounded-t-3xl lg:rounded-2xl border border-slate-800 bg-[#0E1420] shadow-2xl overflow-hidden">
        <div className="lg:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-800/90">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2
                id="signal-modal-title"
                className="text-lg font-bold tracking-tight text-slate-100 font-mono"
              >
                {signal.symbol}
              </h2>
              <span
                className={`text-xs font-bold tracking-wide px-2 py-0.5 rounded ${
                  isBuy
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-rose-500/15 text-rose-400'
                }`}
              >
                {isBuy ? 'COMPRA' : 'VENDA'}
              </span>
              <span className="text-xs font-mono tabular-nums text-cyan-300">
                {signal.confluenceScore}/100
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5 truncate">
              Destino: <strong className={mode === 'live' ? 'text-rose-300' : 'text-cyan-300'}>{modeBadge}</strong> · Só envia ordem após a tua confirmação
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ficha de sinal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {/* Execution Receipt / Error Banner */}
          {execResult && (
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                execResult.ok
                  ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
              }`}
            >
              {execResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {execResult.ok ? 'Ordem Enviada com Sucesso' : 'Ordem Não Executada'}
                </p>
                <p className="leading-relaxed">{execResult.message}</p>
              </div>
            </div>
          )}

          {/* Blocked Reasons Warning */}
          {signal.blockedReasons.length > 0 && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3.5 text-xs text-amber-200 space-y-1">
              <div className="flex items-center gap-2 font-semibold text-amber-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>Aviso dos filtros de qualidade</span>
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-amber-200/90">
                {signal.blockedReasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Interactive Order Ticket Controls (Lot + TP choice) */}
          <div className="rounded-2xl border border-slate-800 bg-[#121826] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100">
                Configurar Ordem para Envio Direto
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                Spread {signal.spreadPips}p ({signal.spreadToSlPct}% SL)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Lot Stepper */}
              <div>
                <span className="text-xs text-slate-400 block mb-1.5">
                  Volume (Lotes · mín. {minLot.toFixed(2)})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => adjustLot(-lotStep)}
                    aria-label="Diminuir lote"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-cyan-500"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <div className="flex-1 min-h-[44px] flex items-center justify-center rounded-xl border border-slate-700 bg-[#0B0F17] font-mono text-base font-bold tabular-nums text-cyan-300">
                    {selectedLot.toFixed(2)}
                  </div>
                  <button
                    type="button"
                    onClick={() => adjustLot(lotStep)}
                    aria-label="Aumentar lote"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-700 bg-[#0B0F17] text-slate-200 hover:border-cyan-500"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Take Profit Choice */}
              <div>
                <span className="text-xs text-slate-400 block mb-1.5">
                  Alvo Take Profit anexado à ordem
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTp('TP1');
                      setConfirmStep(false);
                    }}
                    className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-mono transition-colors ${
                      selectedTp === 'TP1'
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-bold'
                        : 'border-slate-700 bg-[#0B0F17] text-slate-400'
                    }`}
                  >
                    TP1 · {signal.takeProfit1.toFixed(digits)}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTp('TP2');
                      setConfirmStep(false);
                    }}
                    className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-mono transition-colors ${
                      selectedTp === 'TP2'
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-bold'
                        : 'border-slate-700 bg-[#0B0F17] text-slate-400'
                    }`}
                  >
                    TP2 · {signal.takeProfit2.toFixed(digits)}
                  </button>
                </div>
              </div>
            </div>

            {/* Live Risk & Price Levels (1-tap copy for manual cTrader entry) */}
            <div className="pt-3 border-t border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Toca num valor para copiar direto para a app cTrader</span>
                <button
                  type="button"
                  onClick={() => void copyText('LOT', selectedLot.toFixed(2))}
                  className="font-mono text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                >
                  {copiedKey === 'LOT' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400">Lote copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Lote {selectedLot.toFixed(2)}</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
                <button
                  type="button"
                  onClick={() => void copyText('ENTRY', signal.entryPrice.toFixed(digits))}
                  className="text-left rounded-xl border border-slate-800 bg-[#0B0F17] px-2.5 py-2 hover:border-cyan-500/50 active:scale-[0.98] transition"
                >
                  <div className="font-sans text-[11px] text-slate-500 flex items-center justify-between gap-1">
                    <span>Entrada</span>
                    {copiedKey === 'ENTRY' ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                    )}
                  </div>
                  <div className="font-bold text-cyan-300 mt-0.5">
                    {copiedKey === 'ENTRY' ? 'Copiado!' : signal.entryPrice.toFixed(digits)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void copyText('SL', signal.stopLoss.toFixed(digits))}
                  className="text-left rounded-xl border border-slate-800 bg-[#0B0F17] px-2.5 py-2 hover:border-rose-500/50 active:scale-[0.98] transition"
                >
                  <div className="font-sans text-[11px] text-slate-500 flex items-center justify-between gap-1">
                    <span>SL ({signal.risk.stopLossPips}p)</span>
                    {copiedKey === 'SL' ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                    )}
                  </div>
                  <div className="font-bold text-rose-400 mt-0.5 truncate">
                    {copiedKey === 'SL'
                      ? 'Copiado!'
                      : `${signal.stopLoss.toFixed(digits)} (-€${dynamicRisk.riskEur.toFixed(2)})`}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void copyText('TP', chosenTpPrice.toFixed(digits))}
                  className="text-left rounded-xl border border-slate-800 bg-[#0B0F17] px-2.5 py-2 hover:border-emerald-500/50 active:scale-[0.98] transition"
                >
                  <div className="font-sans text-[11px] text-slate-500 flex items-center justify-between gap-1">
                    <span>{selectedTp} ({chosenTpPips}p)</span>
                    {copiedKey === 'TP' ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 text-slate-500 shrink-0" />
                    )}
                  </div>
                  <div className="font-bold text-emerald-400 mt-0.5 truncate">
                    {copiedKey === 'TP'
                      ? 'Copiado!'
                      : `${chosenTpPrice.toFixed(digits)} (+€${dynamicRisk.rewardEur.toFixed(2)})`}
                  </div>
                </button>

                <div className="rounded-xl border border-slate-800/70 bg-[#0B0F17]/60 px-2.5 py-2">
                  <div className="font-sans text-[11px] text-slate-500">
                    Margem (1:{signal.risk.leverage})
                  </div>
                  <div
                    className={`font-bold mt-0.5 ${
                      dynamicRisk.marginOk ? 'text-slate-100' : 'text-rose-400'
                    }`}
                  >
                    €{dynamicRisk.marginEur.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            {!dynamicRisk.marginOk && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200">
                Margem necessária (€{dynamicRisk.marginEur.toFixed(2)}) acima da banca atual (€{signal.risk.accountBalanceEur.toFixed(2)}). Em conta de 10 €, dá prioridade a pares Forex como AUDUSD/EURUSD com 0.01 lote.
              </div>
            )}
          </div>

          {/* Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                Gráfico e Zonas Institucionais
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-0.5 border border-slate-800">
                {(['H1', 'M15', 'M5'] as Timeframe[]).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setChartTf(tf)}
                    className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md transition-colors ${
                      chartTf === tf
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>
            <CandlestickChart
              candles={candlesByTf[chartTf] ?? []}
              digits={digits}
              orderBlock={chartTf !== 'H1' ? signal.m15.activeOrderBlock : null}
              fvg={chartTf !== 'H1' ? signal.m15.activeFvg : null}
              entryPrice={signal.entryPrice}
              stopLoss={signal.stopLoss}
              takeProfit1={signal.takeProfit1}
              takeProfit2={signal.takeProfit2}
              height={200}
            />
          </div>

          {/* MTF Breakdown */}
          <div className="rounded-xl border border-slate-800 bg-[#121826] p-4 space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-semibold text-cyan-300">H1 Tendência</span>
                <p className="text-slate-300 mt-0.5">{signal.h1.summary}</p>
              </div>
              <span className="font-mono font-semibold tabular-nums text-slate-200 shrink-0">
                {signal.h1.score}/25
              </span>
            </div>
            <div className="border-t border-slate-800/80 pt-2 flex items-start justify-between gap-3">
              <div>
                <span className="font-semibold text-cyan-300">M15 Smart Money</span>
                <p className="text-slate-300 mt-0.5">{signal.m15.summary}</p>
              </div>
              <span className="font-mono font-semibold tabular-nums text-slate-200 shrink-0">
                {signal.m15.score}/30
              </span>
            </div>
            <div className="border-t border-slate-800/80 pt-2 flex items-start justify-between gap-3">
              <div>
                <span className="font-semibold text-cyan-300">M5 Gatilho & Momentum</span>
                <p className="text-slate-300 mt-0.5">{signal.m5.summary}</p>
              </div>
              <span className="font-mono font-semibold tabular-nums text-slate-200 shrink-0">
                {signal.m5.score}/25
              </span>
            </div>
          </div>

          {/* Optional Gemini AI Context */}
          {aiEnabled && (
            <div className="rounded-xl border border-slate-800 bg-[#121826] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-100">
                    Resumo Técnico Assistido (IA Gemini)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Avaliação qualitativa em PT-PT sobre os níveis calculados.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void handleRequestAi()}
                  className="min-h-[38px] px-3 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-semibold hover:bg-cyan-500/25 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{aiLoading ? 'A analisar...' : localAi ? 'Atualizar' : 'Explicar'}</span>
                </button>
              </div>
              {aiError && <p className="text-xs text-rose-400">{aiError}</p>}
              {localAi && (
                <div className="space-y-1.5 text-xs text-slate-200 border-t border-slate-800 pt-2.5 leading-relaxed">
                  <div className="font-semibold text-cyan-300">
                    Qualidade: {localAi.qualityRating}
                  </div>
                  <p>{localAi.technicalSummary}</p>
                  <p className="text-slate-400">{localAi.riskChecklist}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Order Execution Confirmation Footer */}
        <div className="px-4 sm:px-6 py-3.5 pb-safe border-t border-slate-800 bg-[#0B0F17]/95 space-y-2.5">
          {!confirmStep ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={sending || scannerPaused}
                onClick={() => setConfirmStep(true)}
                className={`flex-1 min-h-[48px] rounded-xl font-bold text-sm active:scale-[0.99] transition inline-flex items-center justify-center gap-2 disabled:opacity-40 ${
                  isBuy
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'bg-rose-500 text-white hover:bg-rose-400'
                }`}
              >
                <Send className="w-4 h-4" />
                <span>
                  Mandar Ordem {isBuy ? 'COMPRA' : 'VENDA'} ({selectedLot.toFixed(2)} {signal.symbol})
                </span>
              </button>

              <button
                type="button"
                onClick={() => void copyText('ALL', fullSummaryText)}
                aria-label="Copiar resumo da ordem"
                className="min-h-[48px] px-3.5 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedKey === 'ALL' ? (
                  <>
                    <ClipboardCheck className="w-4 h-4 text-emerald-400" />
                    <span className="hidden sm:inline text-emerald-400">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span className="hidden sm:inline">Copiar</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 space-y-2.5">
              <div className="text-xs text-amber-100 leading-relaxed">
                <strong>Confirmas enviar esta ordem agora?</strong>{' '}
                {isBuy ? 'COMPRA' : 'VENDA'} <span className="font-mono font-bold">{selectedLot.toFixed(2)} {signal.symbol}</span> em{' '}
                <strong className={mode === 'live' ? 'text-rose-300' : 'text-cyan-300'}>{modeBadge}</strong> com SL{' '}
                <span className="font-mono">{signal.stopLoss.toFixed(digits)}</span> e TP{' '}
                <span className="font-mono">{chosenTpPrice.toFixed(digits)}</span> (Risco est. -€{dynamicRisk.riskEur.toFixed(2)}).
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleConfirmSend()}
                  className="flex-1 min-h-[44px] rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{sending ? 'A enviar para cTrader...' : 'Sim, Confirmar e Enviar Ordem'}</span>
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setConfirmStep(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
