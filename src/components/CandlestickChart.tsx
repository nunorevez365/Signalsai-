import React from 'react';
import type { Candle, FairValueGap, OrderBlock } from '../types/trading';

interface CandlestickChartProps {
  candles: Candle[];
  digits: number;
  orderBlock?: OrderBlock | null;
  fvg?: FairValueGap | null;
  entryPrice?: number;
  stopLoss?: number;
  takeProfit1?: number;
  takeProfit2?: number;
  height?: number;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  candles,
  digits,
  orderBlock,
  fvg,
  entryPrice,
  stopLoss,
  takeProfit1,
  takeProfit2,
  height = 220,
}) => {
  const visible = candles.slice(-42);
  if (visible.length < 5) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center rounded-xl border border-slate-800/80 bg-[#080C14] text-xs text-slate-500"
      >
        A aguardar histórico de velas...
      </div>
    );
  }

  const width = 560;
  const padTop = 16;
  const padBottom = 18;
  const padLeft = 8;
  const padRight = 72;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pricePoints: number[] = [];
  for (const c of visible) {
    pricePoints.push(c.high, c.low);
  }
  if (entryPrice) pricePoints.push(entryPrice);
  if (stopLoss) pricePoints.push(stopLoss);
  if (takeProfit1) pricePoints.push(takeProfit1);
  if (orderBlock) pricePoints.push(orderBlock.high, orderBlock.low);
  if (fvg) pricePoints.push(fvg.top, fvg.bottom);

  const minRaw = Math.min(...pricePoints);
  const maxRaw = Math.max(...pricePoints);
  const padRange = Math.max((maxRaw - minRaw) * 0.08, 1e-6);
  const minPrice = minRaw - padRange;
  const maxPrice = maxRaw + padRange;
  const range = maxPrice - minPrice;

  const yOf = (price: number) => padTop + ((maxPrice - price) / range) * plotH;
  const stepX = plotW / visible.length;
  const candleW = Math.max(3, Math.min(9, stepX * 0.64));

  const gridPrices = [0, 0.25, 0.5, 0.75, 1].map((t) => maxPrice - t * range);

  const renderLevelLine = (
    price: number | undefined,
    label: string,
    color: string,
    dashed = false,
  ) => {
    if (price === undefined) return null;
    const y = yOf(price);
    if (y < padTop - 4 || y > height - padBottom + 4) return null;
    return (
      <g key={label}>
        <line
          x1={padLeft}
          y1={y}
          x2={width - padRight}
          y2={y}
          stroke={color}
          strokeWidth={1.1}
          strokeDasharray={dashed ? '4 3' : undefined}
          opacity={0.9}
        />
        <rect
          x={width - padRight + 2}
          y={y - 8}
          width={padRight - 4}
          height={16}
          rx={3}
          fill={color}
        />
        <text
          x={width - padRight + 6}
          y={y + 3.5}
          fill="#061018"
          fontSize="9"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          {label} {price.toFixed(digits > 3 ? 4 : digits)}
        </text>
      </g>
    );
  };

  return (
    <div className="w-full overflow-hidden rounded-xl border border-slate-800/90 bg-[#080C14]">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block w-full h-auto"
        role="img"
        aria-label="Gráfico técnico de velas e zonas institucionais"
      >
        {/* Horizontal grid */}
        {gridPrices.map((p, idx) => {
          const y = yOf(p);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#1E293B"
                strokeWidth={0.7}
                opacity={0.55}
              />
              <text
                x={width - padRight + 6}
                y={y + 3}
                fill="#64748B"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {p.toFixed(digits)}
              </text>
            </g>
          );
        })}

        {/* M15 Order Block Zone */}
        {orderBlock && (
          <g>
            <rect
              x={padLeft}
              y={yOf(orderBlock.high)}
              width={plotW}
              height={Math.max(4, yOf(orderBlock.low) - yOf(orderBlock.high))}
              fill={orderBlock.type === 'BULLISH' ? '#10B981' : '#F43F5E'}
              opacity={0.14}
            />
            <text
              x={padLeft + 6}
              y={yOf(orderBlock.high) + 11}
              fill={orderBlock.type === 'BULLISH' ? '#34D399' : '#FB7185'}
              fontSize="9"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              OB {orderBlock.structureType}
            </text>
          </g>
        )}

        {/* M15 Fair Value Gap Zone */}
        {fvg && (
          <g>
            <rect
              x={padLeft}
              y={yOf(fvg.top)}
              width={plotW}
              height={Math.max(3, yOf(fvg.bottom) - yOf(fvg.top))}
              fill="#06B6D4"
              opacity={0.14}
            />
            <text
              x={padLeft + 62}
              y={yOf(fvg.top) + 11}
              fill="#22D3EE"
              fontSize="9"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              FVG
            </text>
          </g>
        )}

        {/* Candles */}
        {visible.map((c, idx) => {
          const cx = padLeft + idx * stepX + stepX / 2;
          const isUp = c.close >= c.open;
          const color = isUp ? '#10B981' : '#F43F5E';
          const yHigh = yOf(c.high);
          const yLow = yOf(c.low);
          const yOpen = yOf(c.open);
          const yClose = yOf(c.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

          return (
            <g key={c.timestamp + '-' + idx}>
              <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.1} />
              <rect
                x={cx - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={color}
                rx={0.8}
              />
            </g>
          );
        })}

        {/* Deterministic Trade Levels */}
        {renderLevelLine(takeProfit2, 'TP2', '#34D399', true)}
        {renderLevelLine(takeProfit1, 'TP1', '#10B981', false)}
        {renderLevelLine(entryPrice, 'ENT', '#22D3EE', false)}
        {renderLevelLine(stopLoss, 'SL', '#FB7185', false)}
      </svg>
    </div>
  );
};
