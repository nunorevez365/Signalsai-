import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react';
import { SYMBOL_SPEC_MAP } from '../config/ctraderProtocol';
import type {
  DailyProtectionConfig,
  DailyProtectionState,
  OpenPosition,
  TradingSignal,
} from '../types/trading';
import { getLisbonSessionInfo } from '../engine/sessionFilter';

interface SignalsViewProps {
  signals: TradingSignal[];
  positions: OpenPosition[];
  protectionConfig: DailyProtectionConfig;
  protectionState: DailyProtectionState;
  scannerPaused: boolean;
  onUnlockScanner: () => void;
  onRescan: () => void;
  onSelectSignal: (signal: TradingSignal) => void;
  onClosePosition: (positionId: number) => Promise<void>;
  lastScanAt: number;
}

type FilterTab = 'ACTIVE' | 'ALL' | 'BLOCKED';

export const SignalsView: React.FC<SignalsViewProps> = ({
  signals,
  positions,
  protectionConfig,
  protectionState,
  scannerPaused,
  onUnlockScanner,
  onRescan,
  onSelectSignal,
  onClosePosition,
  lastScanAt,
}) => {
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [closingId, setClosingId] = useState<number | null>(null);

  const session = getLisbonSessionInfo();

  const counts = useMemo(() => {
    let active = 0;
    let blocked = 0;
    for (const s of signals) {
      if (s.status === 'ACTIVE') active += 1;
      if (s.status === 'BLOCKED') blocked += 1;
    }
    return { active, blocked, total: signals.length };
  }, [signals]);

  const filteredSignals = useMemo(() => {
    const list = signals.filter((s) => {
      if (filter === 'ACTIVE') return s.status === 'ACTIVE';
      if (filter === 'BLOCKED') return s.status === 'BLOCKED';
      return true;
    });
    return [...list].sort((a, b) => {
      const rank = (st: TradingSignal['status']) => (st === 'ACTIVE' ? 0 : st === 'WATCHING' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      return b.confluenceScore - a.confluenceScore;
    });
  }, [signals, filter]);

  const targetPct = Math.round(
    (protectionConfig.dailyTargetEur / Math.max(1, protectionConfig.accountBalanceEur)) * 100,
  );
  const stopPct = Math.round(
    (protectionConfig.dailyStopLossEur / Math.max(1, protectionConfig.accountBalanceEur)) * 100,
  );

  const progressToGoal = Math.max(
    -100,
    Math.min(
      100,
      Math.round((protectionState.pnlTodayEur / Math.max(0.01, protectionConfig.dailyTargetEur)) * 100),
    ),
  );

  const pauseMessage =
    protectionState.pauseReason === 'STOP_WIN'
      ? `Meta diária atingida (+€${protectionState.pnlTodayEur.toFixed(2)} / +€${protectionConfig.dailyTargetEur.toFixed(2)}). Scanner em pausa automática para preservar os ganhos.`
      : protectionState.pauseReason === 'STOP_LOSS'
        ? `Limite de perda diária atingido (€${protectionState.pnlTodayEur.toFixed(2)} / -€${protectionConfig.dailyStopLossEur.toFixed(2)}). Scanner em pausa automática para proteger a banca.`
        : `Limite diário de ${protectionConfig.maxDailySignals} sinais/ordens atingido. Scanner em pausa até amanhã (00:00 Lisboa).`;

  const handleClose = async (posId: number) => {
    setClosingId(posId);
    await onClosePosition(posId);
    setClosingId(null);
  };

  return (
    <div className="space-y-5">
      {/* Gestor de Meta e Proteção Diária */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-100">
              Gestor de Meta e Proteção Diária
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
              <span>{session.sessionName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{session.lisbonTime} Lisboa</span>
              <span aria-hidden="true">·</span>
              <span>Envio de ordem apenas com a tua confirmação</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRescan}
            disabled={scannerPaused}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-700 bg-slate-900/80 text-xs font-semibold text-slate-100 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar Scanner</span>
          </button>
        </div>

        {/* 4 KPI Figures */}
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-800/80">
          <div>
            <div className="text-xs text-slate-400">Resultado Hoje</div>
            <div
              className={`mt-1 text-xl font-mono font-bold tabular-nums ${
                protectionState.pnlTodayEur > 0
                  ? 'text-emerald-400'
                  : protectionState.pnlTodayEur < 0
                    ? 'text-rose-400'
                    : 'text-slate-100'
              }`}
            >
              {protectionState.pnlTodayEur >= 0 ? '+' : ''}€{protectionState.pnlTodayEur.toFixed(2)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500">
              Banca €{protectionConfig.accountBalanceEur.toFixed(2)}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Meta Diária (Stop Win)</div>
            <div className="mt-1 text-xl font-mono font-bold tabular-nums text-emerald-400">
              +€{protectionConfig.dailyTargetEur.toFixed(2)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500">
              +{targetPct}% referência diária
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Proteção (Stop Loss)</div>
            <div className="mt-1 text-xl font-mono font-bold tabular-nums text-rose-400">
              -€{protectionConfig.dailyStopLossEur.toFixed(2)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500">
              -{stopPct}% limite máximo
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Ordens Hoje</div>
            <div className="mt-1 text-xl font-mono font-bold tabular-nums text-cyan-300">
              {Math.max(protectionState.tradesCountToday, protectionState.signalsTakenToday)}/{protectionConfig.maxDailySignals}
            </div>
            <div className="text-[11px] text-slate-500">
              {scannerPaused ? 'Scanner em pausa' : 'Scanner operacional'}
            </div>
          </div>
        </div>

        {/* Disciplined progress bar */}
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
            <span>-€{protectionConfig.dailyStopLossEur.toFixed(2)}</span>
            <span>Progresso diário ({progressToGoal}%)</span>
            <span>+€{protectionConfig.dailyTargetEur.toFixed(2)}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                protectionState.pnlTodayEur < 0 ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, Math.abs(progressToGoal))}%` }}
            />
          </div>
        </div>
      </section>

      {/* Posições Abertas (Live / Demo / Simulador) */}
      {positions.length > 0 && (
        <section className="rounded-2xl border border-cyan-500/35 bg-[#111929] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-100">
              Posições Abertas ({positions.length})
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              P&amp;L Aberto:{' '}
              <strong
                className={
                  positions.reduce((a, p) => a + p.unrealizedPnlEur, 0) >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }
              >
                {positions.reduce((a, p) => a + p.unrealizedPnlEur, 0) >= 0 ? '+' : ''}€
                {positions.reduce((a, p) => a + p.unrealizedPnlEur, 0).toFixed(2)}
              </strong>
            </span>
          </div>

          <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
            {positions.map((pos) => {
              const digits = SYMBOL_SPEC_MAP[pos.symbol]?.digits ?? 5;
              const isPosBuy = pos.direction === 'BUY';
              const isProfit = pos.unrealizedPnlEur >= 0;
              return (
                <div
                  key={pos.positionId}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-mono text-sm">
                      <span className="font-bold text-slate-100">{pos.symbol}</span>
                      <span className={isPosBuy ? 'text-emerald-400 font-bold text-xs' : 'text-rose-400 font-bold text-xs'}>
                        {isPosBuy ? 'COMPRA' : 'VENDA'} {pos.lot.toFixed(2)}
                      </span>
                      <span className="text-xs text-slate-500">#{pos.positionId}</span>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-400">
                      Ent. {pos.entryPrice.toFixed(digits)} → Atual {pos.currentPrice.toFixed(digits)}
                      {pos.stopLoss ? ` · SL ${pos.stopLoss.toFixed(digits)}` : ''}
                      {pos.takeProfit ? ` · TP ${pos.takeProfit.toFixed(digits)}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3">
                    <div className="text-right font-mono tabular-nums">
                      <div className={`text-sm font-bold ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {isProfit ? '+' : ''}€{pos.unrealizedPnlEur.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {pos.unrealizedPips >= 0 ? '+' : ''}
                        {pos.unrealizedPips.toFixed(1)} pips
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={closingId === pos.positionId}
                      onClick={() => void handleClose(pos.positionId)}
                      className="min-h-[40px] px-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 text-xs font-semibold hover:bg-rose-500/20 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>{closingId === pos.positionId ? 'A fechar...' : 'Fechar'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Automatic Daily Pause Banner */}
      {scannerPaused && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-950/25 p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-amber-300">
                Proteção Diária Ativada — Scanner em Pausa Automática
              </h2>
              <p className="text-xs text-amber-100/90 leading-relaxed">{pauseMessage}</p>
            </div>
          </div>

          {!confirmUnlock ? (
            <button
              type="button"
              onClick={() => setConfirmUnlock(true)}
              className="min-h-[42px] px-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-xs font-semibold hover:bg-amber-500/20 inline-flex items-center gap-2 transition-colors"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Desbloquear Scanner Manualmente</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmUnlock(false);
                  onUnlockScanner();
                }}
                className="min-h-[42px] px-4 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 transition-colors"
              >
                Confirmar Desbloqueio Hoje
              </button>
              <button
                type="button"
                onClick={() => setConfirmUnlock(false)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-700 text-slate-300 text-xs hover:bg-slate-800"
              >
                Manter Proteção Ativa
              </button>
            </div>
          )}
        </section>
      )}

      {/* Filter Bar & Scanner Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl bg-[#121826] p-1 border border-slate-800">
          {(
            [
              { id: 'ALL', label: `Todos (${counts.total})` },
              { id: 'ACTIVE', label: `Ativos (${counts.active})` },
              { id: 'BLOCKED', label: `Bloqueados (${counts.blocked})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500 font-mono tabular-nums">
          <Clock className="w-3.5 h-3.5" />
          <span>
            Última leitura:{' '}
            {new Date(lastScanAt).toLocaleTimeString('pt-PT', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
      </div>

      {/* Signals Feed */}
      {scannerPaused ? (
        <div className="rounded-2xl border border-slate-800 bg-[#121826]/60 p-8 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-200">
            Novos sinais suspensos pela Proteção Diária
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            A gestão de risco consistente protege a tua banca de €{protectionConfig.accountBalanceEur.toFixed(2)}. O scanner retomará automaticamente amanhã às 00:00 (Hora de Lisboa).
          </p>
        </div>
      ) : filteredSignals.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#121826]/60 p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-200">
            Nenhum sinal corresponde a este filtro neste momento
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            O motor quantitativo exige alinhamento H1 + zona institucional M15 + gatilho M5 + filtros de spread e risco/retorno antes de aprovar um sinal.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filteredSignals.map((sig) => {
            const spec = SYMBOL_SPEC_MAP[sig.symbol];
            const digits = spec?.digits ?? 5;
            const isBuy = sig.direction === 'BUY';
            const isActive = sig.status === 'ACTIVE';
            const isBlocked = sig.status === 'BLOCKED';

            return (
              <button
                key={sig.symbol}
                type="button"
                onClick={() => onSelectSignal(sig)}
                className={`text-left w-full rounded-2xl border p-4 transition-all active:scale-[0.995] ${
                  isActive
                    ? 'border-cyan-500/35 bg-[#121826] hover:border-cyan-400/60'
                    : 'border-slate-800/90 bg-[#101622] hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold font-mono text-slate-100">
                        {sig.symbol}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 text-xs font-bold ${
                          isBuy ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isBuy ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {isBuy ? 'COMPRA' : 'VENDA'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
                      <span
                        className={
                          isActive
                            ? 'text-emerald-400 font-medium'
                            : isBlocked
                              ? 'text-amber-400 font-medium'
                              : 'text-slate-400'
                        }
                      >
                        {isActive ? 'Pronto para Enviar' : isBlocked ? 'Bloqueado por Filtro' : 'Em Observação'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">R:R 1:{sig.riskRewardRatio}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Spread {sig.spreadPips}p</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs text-slate-400">Confluência</div>
                    <div
                      className={`text-lg font-mono font-bold tabular-nums ${
                        sig.confluenceScore >= 75
                          ? 'text-emerald-400'
                          : sig.confluenceScore >= 60
                            ? 'text-cyan-300'
                            : 'text-slate-400'
                      }`}
                    >
                      {sig.confluenceScore}
                      <span className="text-xs text-slate-500 font-normal">/100</span>
                    </div>
                  </div>
                </div>

                <div className="mt-3.5 grid grid-cols-3 gap-2 pt-3 border-t border-slate-800/80 font-mono tabular-nums">
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">Entrada</div>
                    <div className="text-xs sm:text-sm font-semibold text-cyan-300">
                      {sig.entryPrice.toFixed(digits)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">
                      SL ({sig.risk.stopLossPips}p)
                    </div>
                    <div className="text-xs sm:text-sm font-semibold text-rose-400">
                      {sig.stopLoss.toFixed(digits)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-slate-500">
                      TP1 (+{sig.risk.tp1Pips}p)
                    </div>
                    <div className="text-xs sm:text-sm font-semibold text-emerald-400">
                      {sig.takeProfit1.toFixed(digits)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex items-center justify-between gap-2 text-xs">
                  <div className="text-slate-400 truncate">
                    <span className="font-mono tabular-nums text-slate-300">
                      {sig.risk.suggestedLot.toFixed(2)} lote (-€{sig.risk.estimatedRiskEur.toFixed(2)})
                    </span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="text-cyan-400 font-medium">Abrir e Mandar Ordem</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-cyan-400 shrink-0" />
                </div>

                {(isBlocked || !sig.risk.marginSufficient) && (
                  <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-amber-300/90">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span className="line-clamp-1">
                      {isBlocked
                        ? sig.blockedReasons[0]
                        : `Margem €${sig.risk.estimatedMarginEur.toFixed(2)} excede banca de €${sig.risk.accountBalanceEur.toFixed(2)}`}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
