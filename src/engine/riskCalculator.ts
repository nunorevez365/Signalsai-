import type { DailyProtectionConfig, RiskPlan, SymbolSpec } from '../types/trading';

/**
 * Calcula de forma 100% determinística a lotagem, risco real em €, ganho potencial e margem
 * para contas em EUR (incluindo micro-contas de 10,00 € na Fusion Markets cTrader).
 */
export function calculateRiskPlan(
  spec: SymbolSpec,
  stopLossPips: number,
  tp1Pips: number,
  tp2Pips: number,
  protection: DailyProtectionConfig,
): RiskPlan {
  const balance = Math.max(1, protection.accountBalanceEur);
  const leverage = Math.max(1, protection.leverage);
  const riskPct = Math.max(0.5, Math.min(25, protection.riskPerTradePct));
  const safeSlPips = Math.max(1, stopLossPips);

  const riskBudgetEur = Number(((balance * riskPct) / 100).toFixed(2));
  // Pip value at 1.00 lot = pipValuePerMicroLotEur * 100
  const pipValuePerFullLotEur = spec.pipValuePerMicroLotEur * 100;
  const rawLots = riskBudgetEur / (safeSlPips * pipValuePerFullLotEur);

  // Micro-contas (<= 50 €, como banca de 10 €) iniciam sempre no lote mínimo (0.01) por defeito
  const isMicroAccount = balance <= 50;
  const steppedLots = isMicroAccount
    ? spec.minLot
    : Math.floor(rawLots / spec.lotStep) * spec.lotStep;
  const minLotEnforced = isMicroAccount || steppedLots < spec.minLot;
  const suggestedLot = Number(Math.max(spec.minLot, steppedLots).toFixed(2));

  const pipValueAtSuggestedLot = suggestedLot * pipValuePerFullLotEur;
  const estimatedRiskEur = Number((safeSlPips * pipValueAtSuggestedLot).toFixed(2));
  const estimatedRiskPctOfBalance = Number(((estimatedRiskEur / balance) * 100).toFixed(1));
  const estimatedTp1Eur = Number((tp1Pips * pipValueAtSuggestedLot).toFixed(2));
  const estimatedTp2Eur = Number((tp2Pips * pipValueAtSuggestedLot).toFixed(2));

  // Margin scales inversely with leverage relative to 1:30 baseline
  const leverageScale = 30 / leverage;
  const estimatedMarginEur = Number(
    (spec.marginRequiredPerMicroLotAt30Eur * leverageScale * (suggestedLot / 0.01)).toFixed(2),
  );
  const marginSufficient = estimatedMarginEur <= balance * 0.85;

  let microAccountWarning: string | null = null;
  if (!marginSufficient) {
    microAccountWarning = `Margem estimada (€${estimatedMarginEur.toFixed(2)} em 1:${leverage}) excede o saldo disponível (€${balance.toFixed(2)}). Evita este ativo com esta banca ou reduz exposição.`;
  } else if (minLotEnforced && estimatedRiskEur > protection.dailyStopLossEur) {
    microAccountWarning = `Lote mínimo (${suggestedLot.toFixed(2)}) implica risco de €${estimatedRiskEur.toFixed(2)}, acima do Stop Loss diário (€${protection.dailyStopLossEur.toFixed(2)}). Aguarda um SL mais curto ou reduz frequência.`;
  } else if (minLotEnforced && estimatedRiskEur > riskBudgetEur * 1.15) {
    microAccountWarning = `Lote mínimo (${suggestedLot.toFixed(2)}) aplicado: risco efetivo €${estimatedRiskEur.toFixed(2)} (${estimatedRiskPctOfBalance}% da banca).`;
  }

  return {
    accountBalanceEur: balance,
    leverage,
    riskPercentTarget: riskPct,
    riskBudgetEur,
    suggestedLot,
    minLotEnforced,
    stopLossPips: Number(safeSlPips.toFixed(1)),
    tp1Pips: Number(tp1Pips.toFixed(1)),
    tp2Pips: Number(tp2Pips.toFixed(1)),
    estimatedRiskEur,
    estimatedRiskPctOfBalance,
    estimatedTp1Eur,
    estimatedTp2Eur,
    estimatedMarginEur,
    marginSufficient,
    microAccountWarning,
  };
}
