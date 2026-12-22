import React, { useMemo, useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_SYMBOLS, SYMBOL_SPEC_MAP } from '../config/ctraderProtocol';
import type {
  DailyProtectionConfig,
  Direction,
  ManualTradeLog,
} from '../types/trading';
import { calculateRiskPlan } from '../engine/riskCalculator';
import { getLisbonSessionInfo } from '../engine/sessionFilter';

interface JournalViewProps {
  protectionConfig: DailyProtectionConfig;
  onUpdateProtectionConfig: (cfg: DailyProtectionConfig) => void;
  tradeLogs: ManualTradeLog[];
  onAddTradeLog: (log: Omit<ManualTradeLog, 'id'>) => void;
  onDeleteTradeLog: (id: string) => void;
}

export const JournalView: React.FC<JournalViewProps> = ({
  protectionConfig,
  onUpdateProtectionConfig,
  tradeLogs,
  onAddTradeLog,
  onDeleteTradeLog,
}) => {
  // Interactive Micro-Account Calculator state
  const [calcSymbol, setCalcSymbol] = useState('AUDUSD');
  const [calcSlPips, setCalcSlPips] = useState('8');
  const [calcRr, setCalcRr] = useState('2.0');

  // Quick manual log form
  const [symbol, setSymbol] = useState('AUDUSD');
  const [direction, setDirection] = useState<Direction>('BUY');
  const [lot, setLot] = useState('0.01');
  const [outcome, setOutcome] = useState<'WIN' | 'LOSS' | 'BREAKEVEN'>('WIN');
  const [pnlInput, setPnlInput] = useState('0.50');
  const [pipsInput, setPipsInput] = useState('6');
  const [notes, setNotes] = useState('');

  const calcPlan = useMemo(() => {
    const spec = SYMBOL_SPEC_MAP[calcSymbol] ?? DEFAULT_SYMBOLS[0];
    const sl = Math.max(1, Number(calcSlPips) || 8);
    const rr = Math.max(1, Number(calcRr) || 2);
    return calculateRiskPlan(spec, sl, sl * rr, sl * (rr + 1), protectionConfig);
  }, [calcSymbol, calcSlPips, calcRr, protectionConfig]);

  const stats = useMemo(() => {
    const total = tradeLogs.length;
    const wins = tradeLogs.filter((t) => t.outcome === 'WIN').length;
    const losses = tradeLogs.filter((t) => t.outcome === 'LOSS').length;
    const netEur = tradeLogs.reduce((acc, t) => acc + t.pnlEur, 0);
    const winrate = total > 0 ? Math.round((wins / total) * 100) : 0;
    return { total, wins, losses, netEur, winrate };
  }, [tradeLogs]);

  const handleAddLog = (e: React.FormEvent) => {
    e.preventDefault();
    const rawPnl = Math.abs(Number(pnlInput.replace(',', '.')) || 0);
    const signedPnl = outcome === 'LOSS' ? -rawPnl : outcome === 'BREAKEVEN' ? 0 : rawPnl;
    const rawPips = Math.abs(Number(pipsInput.replace(',', '.')) || 0);
    const signedPips = outcome === 'LOSS' ? -rawPips : outcome === 'BREAKEVEN' ? 0 : rawPips;

    onAddTradeLog({
      dateLisbon: getLisbonSessionInfo().dateLisbon,
      timestamp: Date.now(),
      symbol,
      direction,
      lot: Math.max(0.01, Number(lot) || 0.01),
      entryPrice: SYMBOL_SPEC_MAP[symbol]?.basePrice ?? 1,
      pnlEur: Number(signedPnl.toFixed(2)),
      pips: Number(signedPips.toFixed(1)),
      outcome,
      notes: notes.trim(),
    });
    setNotes('');
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Daily Protection & Micro-Account Settings */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
          <div>
            <h1 className="text-base font-bold text-slate-100">
              Parâmetros de Banca e Proteção Diária
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Define limites realistas para a tua conta EUR. Sem promessas de lucro garantido — o objetivo é consistência e preservação de capital.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-slate-400">Banca de Referência (€)</span>
              <input
                type="number"
                step="0.5"
                min="5"
                value={protectionConfig.accountBalanceEur}
                onChange={(e) =>
                  onUpdateProtectionConfig({
                    ...protectionConfig,
                    accountBalanceEur: Math.max(1, Number(e.target.value) || 10),
                  })
                }
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Alavancagem da Conta</span>
              <select
                value={protectionConfig.leverage}
                onChange={(e) =>
                  onUpdateProtectionConfig({
                    ...protectionConfig,
                    leverage: Number(e.target.value) || 30,
                  })
                }
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value={30}>1:30 (ESMA / UE)</option>
                <option value={100}>1:100</option>
                <option value={200}>1:200</option>
                <option value={500}>1:500 (Fusion Markets Global)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Meta / Stop Win Diário (€)</span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={protectionConfig.dailyTargetEur}
                onChange={(e) =>
                  onUpdateProtectionConfig({
                    ...protectionConfig,
                    dailyTargetEur: Math.max(0.1, Number(e.target.value) || 1),
                  })
                }
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-emerald-400 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Stop Loss Diário Máx. (€)</span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={protectionConfig.dailyStopLossEur}
                onChange={(e) =>
                  onUpdateProtectionConfig({
                    ...protectionConfig,
                    dailyStopLossEur: Math.max(0.1, Number(e.target.value) || 1),
                  })
                }
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-rose-400 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Risco Alvo por Operação (%)</span>
              <input
                type="number"
                step="0.5"
                min="1"
                max="15"
                value={protectionConfig.riskPerTradePct}
                onChange={(e) =>
                  onUpdateProtectionConfig({
                    ...protectionConfig,
                    riskPerTradePct: Math.max(1, Math.min(15, Number(e.target.value) || 5)),
                  })
                }
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Máx. Sinais / Dia</span>
              <input
                type="number"
                step="1"
                min="1"
                max="10"
                value={protectionConfig.maxDailySignals}
                onChange={(e) =>
                  onUpdateProtectionConfig({
                    ...protectionConfig,
                    maxDailySignals: Math.max(1, Math.min(10, Number(e.target.value) || 3)),
                  })
                }
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>
          </div>
        </section>

        {/* Right: Micro-Account (€10) Lot & Margin Simulator */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-bold text-slate-100">
              Calculadora de Lote e Margem (€{protectionConfig.accountBalanceEur.toFixed(2)})
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block">
              <span className="text-xs text-slate-400">Ativo</span>
              <select
                value={calcSymbol}
                onChange={(e) => setCalcSymbol(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-2.5 text-xs font-mono text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                {DEFAULT_SYMBOLS.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.symbol}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">SL (pips)</span>
              <input
                type="number"
                min="1"
                step="0.5"
                value={calcSlPips}
                onChange={(e) => setCalcSlPips(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">R:R (1:X)</span>
              <input
                type="number"
                min="1"
                step="0.1"
                value={calcRr}
                onChange={(e) => setCalcRr(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80 font-mono tabular-nums">
            <div>
              <div className="text-[11px] font-sans text-slate-400">Lote Sugerido</div>
              <div className="text-base font-bold text-cyan-300">
                {calcPlan.suggestedLot.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">Risco Real</div>
              <div className="text-base font-bold text-rose-400">
                -€{calcPlan.estimatedRiskEur.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">Ganho TP1</div>
              <div className="text-base font-bold text-emerald-400">
                +€{calcPlan.estimatedTp1Eur.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">Margem</div>
              <div
                className={`text-base font-bold ${
                  calcPlan.marginSufficient ? 'text-slate-100' : 'text-rose-400'
                }`}
              >
                €{calcPlan.estimatedMarginEur.toFixed(2)}
              </div>
            </div>
          </div>

          {calcPlan.microAccountWarning && (
            <p className="text-xs text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-xl p-3 leading-relaxed">
              {calcPlan.microAccountWarning}
            </p>
          )}
        </section>
      </div>

      {/* Manual Trade Journal */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-100">Diário de Operações Manuais</h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-400 font-mono tabular-nums">
              <span>{stats.total} registos</span>
              <span aria-hidden="true">·</span>
              <span>Taxa acerto {stats.winrate}%</span>
              <span aria-hidden="true">·</span>
              <span className={stats.netEur >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                Acumulado {stats.netEur >= 0 ? '+' : ''}€{stats.netEur.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Add Manual Trade Form */}
        <form
          onSubmit={handleAddLog}
          className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-3 border-t border-slate-800/80"
        >
          <select
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            aria-label="Ativo"
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0B0F17] px-2.5 text-xs font-mono text-slate-100"
          >
            {DEFAULT_SYMBOLS.map((s) => (
              <option key={s.symbol} value={s.symbol}>
                {s.symbol}
              </option>
            ))}
          </select>

          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as Direction)}
            aria-label="Direção"
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0B0F17] px-2.5 text-xs font-semibold text-slate-100"
          >
            <option value="BUY">COMPRA</option>
            <option value="SELL">VENDA</option>
          </select>

          <select
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as 'WIN' | 'LOSS' | 'BREAKEVEN')}
            aria-label="Resultado"
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0B0F17] px-2.5 text-xs font-semibold text-slate-100"
          >
            <option value="WIN">Ganho (+)</option>
            <option value="LOSS">Perda (-)</option>
            <option value="BREAKEVEN">Empate (0)</option>
          </select>

          <input
            type="number"
            step="0.01"
            min="0"
            value={pnlInput}
            onChange={(e) => setPnlInput(e.target.value)}
            placeholder="Valor €"
            aria-label="Resultado em euros"
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono tabular-nums text-slate-100"
          />

          <input
            type="number"
            step="0.01"
            min="0.01"
            value={lot}
            onChange={(e) => setLot(e.target.value)}
            placeholder="Lote"
            aria-label="Lote"
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono tabular-nums text-slate-100"
          />

          <button
            type="submit"
            className="min-h-[42px] rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Registar</span>
          </button>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Nota opcional (ex.: Entrada manual cTrader em OB M15)"
            className="col-span-2 sm:col-span-4 min-h-[40px] rounded-xl border border-slate-800 bg-[#0B0F17] px-3 text-xs text-slate-200 placeholder:text-slate-500"
          />
          <input
            type="number"
            step="0.5"
            min="0"
            value={pipsInput}
            onChange={(e) => setPipsInput(e.target.value)}
            placeholder="Pips"
            aria-label="Pips"
            className="col-span-2 sm:col-span-2 min-h-[40px] rounded-xl border border-slate-800 bg-[#0B0F17] px-3 text-xs font-mono tabular-nums text-slate-200 placeholder:text-slate-500"
          />
        </form>

        {/* Trade History List */}
        {tradeLogs.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-[#0B0F17]/60 p-6 text-center text-xs text-slate-400">
            Ainda não registaste operações hoje. Quando executares uma ordem manualmente na app cTrader, regista aqui o resultado para atualizar o Gestor de Proteção Diária.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
            {tradeLogs.map((item) => (
              <div
                key={item.id}
                className="py-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-bold text-slate-100">{item.symbol}</span>
                    <span
                      className={
                        item.direction === 'BUY' ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
                      }
                    >
                      {item.direction === 'BUY' ? 'COMPRA' : 'VENDA'}
                    </span>
                    <span className="text-slate-500">{item.lot.toFixed(2)} lote</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-500 tabular-nums">{item.dateLisbon}</span>
                  </div>
                  {item.notes && <p className="text-slate-400 mt-0.5 truncate">{item.notes}</p>}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`font-bold ${
                        item.pnlEur > 0
                          ? 'text-emerald-400'
                          : item.pnlEur < 0
                            ? 'text-rose-400'
                            : 'text-slate-300'
                      }`}
                    >
                      {item.pnlEur >= 0 ? '+' : ''}€{item.pnlEur.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.pips >= 0 ? '+' : ''}
                      {item.pips} pips
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteTradeLog(item.id)}
                    aria-label="Eliminar registo"
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800/80 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
