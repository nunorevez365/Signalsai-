import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { DEFAULT_SYMBOLS, SYMBOL_SPEC_MAP } from '../config/ctraderProtocol';
import type {
  Candle,
  DailyProtectionConfig,
  MarketQuote,
  Timeframe,
  TradingSignal,
} from '../types/trading';
import { CandlestickChart } from './CandlestickChart';

interface MarketsViewProps {
  quotes: Record<string, MarketQuote>;
  candlesBySymbol: Record<string, Partial<Record<Timeframe, Candle[]>>>;
  signalsBySymbol: Record<string, TradingSignal>;
  protectionConfig: DailyProtectionConfig;
  onInspectSignal: (signal: TradingSignal) => void;
}

const Sparkline: React.FC<{ points: number[]; positive: boolean }> = ({ points, positive }) => {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, 1e-6);
  const coords = points
    .map((v, i) => {
      const x = (i / (points.length - 1)) * 78;
      const y = 24 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width="80" height="26" viewBox="0 0 80 26" className="overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={positive ? '#10B981' : '#F43F5E'}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
};

export const MarketsView: React.FC<MarketsViewProps> = ({
  quotes,
  candlesBySymbol,
  signalsBySymbol,
  protectionConfig,
  onInspectSignal,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'Todos' | 'Forex' | 'Índices' | 'Metais'>('Todos');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('AUDUSD');
  const [chartTf, setChartTf] = useState<Timeframe>('M15');

  const filteredSpecs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DEFAULT_SYMBOLS.filter((s) => {
      if (category !== 'Todos' && s.category !== category) return false;
      if (!q) return true;
      return s.symbol.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
    });
  }, [query, category]);

  const activeSpec = SYMBOL_SPEC_MAP[selectedSymbol] ?? DEFAULT_SYMBOLS[0];
  const activeQuote = quotes[selectedSymbol];
  const activeSignal = signalsBySymbol[selectedSymbol];
  const activeCandles = candlesBySymbol[selectedSymbol]?.[chartTf] ?? [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Watchlist */}
      <div className="lg:col-span-7 space-y-3.5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar ativo (ex.: AUDUSD, EURUSD, GER40)..."
              className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-[#121826] pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-[#121826] p-1 border border-slate-800 overflow-x-auto">
            {(['Todos', 'Forex', 'Índices', 'Metais'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  category === cat
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800/80 rounded-2xl border border-slate-800/90 bg-[#121826] overflow-hidden">
          {filteredSpecs.map((spec) => {
            const q = quotes[spec.symbol];
            const sig = signalsBySymbol[spec.symbol];
            const isSelected = selectedSymbol === spec.symbol;
            const positive = (q?.dailyChangePct ?? 0) >= 0;
            const marginAtLeverage =
              spec.marginRequiredPerMicroLotAt30Eur * (30 / Math.max(1, protectionConfig.leverage));
            const marginOk = marginAtLeverage <= protectionConfig.accountBalanceEur * 0.85;

            return (
              <button
                key={spec.symbol}
                type="button"
                onClick={() => setSelectedSymbol(spec.symbol)}
                className={`w-full text-left px-4 py-3.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isSelected ? 'bg-cyan-500/8' : 'hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between sm:justify-start gap-3 min-w-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold font-mono text-slate-100">
                        {spec.symbol}
                      </span>
                      <span className="text-[11px] text-slate-500">{spec.category}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs font-mono tabular-nums">
                      <span className={positive ? 'text-emerald-400' : 'text-rose-400'}>
                        {positive ? '+' : ''}
                        {(q?.dailyChangePct ?? 0).toFixed(2)}%
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-400">
                        S: {(q?.spreadPips ?? spec.typicalSpreadPips).toFixed(1)}p
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className={marginOk ? 'text-cyan-400' : 'text-amber-400'}>
                        {marginOk ? 'Viável 10€' : `Margem €${marginAtLeverage.toFixed(1)}`}
                      </span>
                    </div>
                  </div>
                  <div className="sm:hidden">
                    <Sparkline points={q?.sparkline ?? []} positive={positive} />
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div className="hidden sm:block">
                    <Sparkline points={q?.sparkline ?? []} positive={positive} />
                  </div>

                  {/* Bid / Ask Readout */}
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-right">
                    <div className="rounded-lg border border-rose-500/25 bg-rose-950/20 px-2.5 py-1.5 min-w-[88px]">
                      <div className="text-[10px] font-sans text-rose-300/80">Vender</div>
                      <div className="text-xs font-semibold text-rose-300">
                        {q ? q.bid.toFixed(spec.digits) : spec.basePrice.toFixed(spec.digits)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-2.5 py-1.5 min-w-[88px]">
                      <div className="text-[10px] font-sans text-emerald-300/80">Comprar</div>
                      <div className="text-xs font-semibold text-emerald-300">
                        {q ? q.ask.toFixed(spec.digits) : spec.basePrice.toFixed(spec.digits)}
                      </div>
                    </div>
                  </div>

                  {sig && (
                    <div className="hidden md:block text-right min-w-[42px]">
                      <div className="text-[10px] text-slate-500">Score</div>
                      <div className="text-xs font-mono font-bold tabular-nums text-cyan-300">
                        {sig.confluenceScore}
                      </div>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Multi-Timeframe Technical Inspector */}
      <div className="lg:col-span-5 rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4 lg:sticky lg:top-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold font-mono text-slate-100">{activeSpec.symbol}</h2>
            <p className="text-xs text-slate-400">{activeSpec.description}</p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#0B0F17] p-0.5 border border-slate-800">
            {(['H1', 'M15', 'M5'] as Timeframe[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setChartTf(tf)}
                className={`px-2.5 py-1.5 text-xs font-mono font-semibold rounded-md transition-colors ${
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
          candles={activeCandles}
          digits={activeSpec.digits}
          orderBlock={chartTf !== 'H1' ? activeSignal?.m15.activeOrderBlock : null}
          fvg={chartTf !== 'H1' ? activeSignal?.m15.activeFvg : null}
          entryPrice={activeSignal?.entryPrice}
          stopLoss={activeSignal?.stopLoss}
          takeProfit1={activeSignal?.takeProfit1}
          height={230}
        />

        {activeQuote && (
          <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-slate-800/80 font-mono tabular-nums text-xs">
            <div>
              <span className="font-sans text-slate-500 block">Máx. 24h</span>
              <span className="text-slate-200 font-semibold">
                {activeQuote.dailyHigh.toFixed(activeSpec.digits)}
              </span>
            </div>
            <div>
              <span className="font-sans text-slate-500 block">Mín. 24h</span>
              <span className="text-slate-200 font-semibold">
                {activeQuote.dailyLow.toFixed(activeSpec.digits)}
              </span>
            </div>
            <div>
              <span className="font-sans text-slate-500 block">Spread</span>
              <span className="text-cyan-300 font-semibold">
                {activeQuote.spreadPips.toFixed(1)} pips
              </span>
            </div>
          </div>
        )}

        {activeSignal && (
          <div className="space-y-3 pt-3 border-t border-slate-800/80">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">H1 Tendência / SMA 200</span>
                <span className="font-mono text-slate-200">
                  {activeSignal.h1.structure} · {activeSignal.h1.sma200.toFixed(activeSpec.digits)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">M15 Smart Money</span>
                <span className="text-slate-200">
                  {activeSignal.m15.activeOrderBlock
                    ? `OB ${activeSignal.m15.activeOrderBlock.structureType}`
                    : activeSignal.m15.activeFvg
                      ? 'FVG ativo'
                      : 'Sem zona'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">M5 Momentum</span>
                <span className="font-mono tabular-nums text-slate-200">
                  RSI {activeSignal.m5.rsi14} · Fisher {activeSignal.m5.fisherValue.toFixed(2)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onInspectSignal(activeSignal)}
              className="w-full min-h-[44px] rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors"
            >
              Abrir Ficha de Execução Manual ({activeSignal.symbol})
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
