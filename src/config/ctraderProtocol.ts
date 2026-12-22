import type { ConnectionMode, SymbolSpec, Timeframe } from '../types/trading';

/**
 * Mapa centralizado do protocolo JSON da cTrader Open API v2 (Spotware).
 * Documentação oficial: https://help.ctrader.com/open-api/
 * Suporta leitura de mercado/conta + envio manual confirmado de ordens (scope: "trading").
 */
export const CTRADER_ENDPOINTS: Record<Exclude<ConnectionMode, 'simulator'>, string> = {
  demo: 'wss://demo.ctraderapi.com:5036',
  live: 'wss://live.ctraderapi.com:5036',
};

export const CTRADER_TOKEN_ENDPOINT = 'https://openapi.ctrader.com/apps/token';
export const CTRADER_AUTH_BASE_URL = 'https://id.ctrader.com/my/settings/openapi/grantingaccess/';

/**
 * Códigos oficiais ProtoOAPayloadType e ProtoPayloadType (JSON WebSocket).
 */
export const PROTO_OA_PAYLOAD_TYPE = {
  // Common Protobuf Heartbeat
  HEARTBEAT_EVENT: 51,

  // Application & Account Auth
  PROTO_OA_APPLICATION_AUTH_REQ: 2100,
  PROTO_OA_APPLICATION_AUTH_RES: 2101,
  PROTO_OA_ACCOUNT_AUTH_REQ: 2102,
  PROTO_OA_ACCOUNT_AUTH_RES: 2103,

  // Order Execution & Position Management (scope: trading — apenas após confirmação explícita do utilizador)
  PROTO_OA_NEW_ORDER_REQ: 2106,
  PROTO_OA_CANCEL_ORDER_REQ: 2108,
  PROTO_OA_AMEND_ORDER_REQ: 2109,
  PROTO_OA_AMEND_POSITION_SLTP_REQ: 2110,
  PROTO_OA_CLOSE_POSITION_REQ: 2111,

  // Symbols & Account Metadata
  PROTO_OA_SYMBOLS_LIST_REQ: 2114,
  PROTO_OA_SYMBOLS_LIST_RES: 2115,
  PROTO_OA_SYMBOL_BY_ID_REQ: 2116,
  PROTO_OA_SYMBOL_BY_ID_RES: 2117,
  PROTO_OA_TRADER_REQ: 2121,
  PROTO_OA_TRADER_RES: 2122,

  // Open Positions & Execution Events
  PROTO_OA_RECONCILE_REQ: 2124,
  PROTO_OA_RECONCILE_RES: 2125,
  PROTO_OA_EXECUTION_EVENT: 2126,

  // Market Data Spots & Historical Trendbars
  PROTO_OA_SUBSCRIBE_SPOTS_REQ: 2127,
  PROTO_OA_SUBSCRIBE_SPOTS_RES: 2128,
  PROTO_OA_UNSUBSCRIBE_SPOTS_REQ: 2129,
  PROTO_OA_UNSUBSCRIBE_SPOTS_RES: 2130,
  PROTO_OA_SPOT_EVENT: 2131,
  PROTO_OA_ORDER_ERROR_EVENT: 2132,
  PROTO_OA_GET_TRENDBARS_REQ: 2137,
  PROTO_OA_GET_TRENDBARS_RES: 2138,

  // Error & Token / Account Discovery
  PROTO_OA_ERROR_RES: 2142,
  PROTO_OA_GET_ACCOUNTS_BY_ACCESS_TOKEN_REQ: 2149,
  PROTO_OA_GET_ACCOUNTS_BY_ACCESS_TOKEN_RES: 2150,
  PROTO_OA_REFRESH_TOKEN_REQ: 2173,
  PROTO_OA_REFRESH_TOKEN_RES: 2174,
} as const;

export const PROTO_OA_ORDER_TYPE = {
  MARKET: 1,
  LIMIT: 2,
  STOP: 3,
} as const;

export const PROTO_OA_TRADE_SIDE = {
  BUY: 1,
  SELL: 2,
} as const;

export const PROTO_OA_TRENDBAR_PERIOD: Record<Timeframe, number> = {
  M5: 5,
  M15: 7,
  H1: 9,
};

export const CTRADER_HEARTBEAT_INTERVAL_MS = 25_000;
export const CTRADER_PRICE_DIVISOR = 100_000;

/**
 * Converte preço inteiro ProtoOA (escala 10^5) para valor decimal com dígitos do símbolo.
 */
export function decodeProtoPrice(rawPrice: number, digits: number): number {
  return Number((rawPrice / CTRADER_PRICE_DIVISOR).toFixed(digits));
}

/**
 * Converte volume em lotes (ex.: 0.01) para o formato inteiro da cTrader Open API (cêntimos de unidade).
 * Ex.: Forex 0.01 lote = 1.000 unidades => 100.000 no protocolo ProtoOA.
 */
export function encodeCTraderVolume(lots: number, spec: SymbolSpec): number {
  return Math.max(1, Math.round(lots * spec.contractSize * 100));
}

/**
 * Converte distância de Stop Loss / Take Profit em preço para relativeStopLoss/relativeTakeProfit (escala 10^5).
 * Obrigatório pela Spotware em ordens MARKET (orderType = 1).
 */
export function encodeRelativeDistance(priceDistance: number): number {
  return Math.max(1, Math.round(Math.abs(priceDistance) * CTRADER_PRICE_DIVISOR));
}

/**
 * Mascara qualquer token ou segredo para garantir que nunca aparece completo nos logs de diagnóstico.
 */
export function redactSecret(value: string): string {
  if (!value || value.length < 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

/**
 * Especificações de mercados compatíveis com Fusion Markets cTrader.
 */
export const DEFAULT_SYMBOLS: SymbolSpec[] = [
  {
    symbol: 'EURUSD',
    symbolId: 1,
    description: 'Euro / Dólar Americano',
    category: 'Forex',
    digits: 5,
    pipPosition: 4,
    pipSize: 0.0001,
    contractSize: 100_000,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 1.5,
    basePrice: 1.0842,
    typicalSpreadPips: 0.2,
    pipValuePerMicroLotEur: 0.092,
    marginRequiredPerMicroLotAt30Eur: 33.33,
  },
  {
    symbol: 'AUDUSD',
    symbolId: 2,
    description: 'Dólar Australiano / Dólar Americano',
    category: 'Forex',
    digits: 5,
    pipPosition: 4,
    pipSize: 0.0001,
    contractSize: 100_000,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 1.8,
    basePrice: 0.64984,
    typicalSpreadPips: 0.3,
    pipValuePerMicroLotEur: 0.092,
    marginRequiredPerMicroLotAt30Eur: 20.0,
  },
  {
    symbol: 'GBPUSD',
    symbolId: 3,
    description: 'Libra Esterlina / Dólar Americano',
    category: 'Forex',
    digits: 5,
    pipPosition: 4,
    pipSize: 0.0001,
    contractSize: 100_000,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 2.0,
    basePrice: 1.2685,
    typicalSpreadPips: 0.5,
    pipValuePerMicroLotEur: 0.092,
    marginRequiredPerMicroLotAt30Eur: 39.0,
  },
  {
    symbol: 'USDJPY',
    symbolId: 4,
    description: 'Dólar Americano / Iene Japonês',
    category: 'Forex',
    digits: 3,
    pipPosition: 2,
    pipSize: 0.01,
    contractSize: 100_000,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 1.8,
    basePrice: 154.42,
    typicalSpreadPips: 0.4,
    pipValuePerMicroLotEur: 0.06,
    marginRequiredPerMicroLotAt30Eur: 30.8,
  },
  {
    symbol: 'XAUUSD',
    symbolId: 5,
    description: 'Ouro Spot / Dólar Americano',
    category: 'Metais',
    digits: 2,
    pipPosition: 1,
    pipSize: 0.1,
    contractSize: 100,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 3.5,
    basePrice: 2634.8,
    typicalSpreadPips: 1.4,
    pipValuePerMicroLotEur: 0.092,
    marginRequiredPerMicroLotAt30Eur: 121.0,
  },
  {
    symbol: 'GER40',
    symbolId: 6,
    description: 'Índice DAX 40 Alemanha',
    category: 'Índices',
    digits: 2,
    pipPosition: 0,
    pipSize: 1.0,
    contractSize: 1,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 2.5,
    basePrice: 26068.92,
    typicalSpreadPips: 0.8,
    pipValuePerMicroLotEur: 0.01,
    marginRequiredPerMicroLotAt30Eur: 8.69,
  },
  {
    symbol: 'US500',
    symbolId: 7,
    description: 'Índice S&P 500 EUA',
    category: 'Índices',
    digits: 2,
    pipPosition: 0,
    pipSize: 1.0,
    contractSize: 1,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 1.5,
    basePrice: 7333.72,
    typicalSpreadPips: 0.3,
    pipValuePerMicroLotEur: 0.0092,
    marginRequiredPerMicroLotAt30Eur: 2.25,
  },
  {
    symbol: 'US30',
    symbolId: 8,
    description: 'Índice Dow Jones 30 EUA',
    category: 'Índices',
    digits: 2,
    pipPosition: 0,
    pipSize: 1.0,
    contractSize: 1,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 3.0,
    basePrice: 49911.57,
    typicalSpreadPips: 1.6,
    pipValuePerMicroLotEur: 0.0092,
    marginRequiredPerMicroLotAt30Eur: 15.3,
  },
  {
    symbol: 'NAS100',
    symbolId: 9,
    description: 'Índice Nasdaq 100 EUA',
    category: 'Índices',
    digits: 2,
    pipPosition: 0,
    pipSize: 1.0,
    contractSize: 1,
    minLot: 0.01,
    lotStep: 0.01,
    maxSpreadPipsDefault: 2.5,
    basePrice: 27842.5,
    typicalSpreadPips: 0.8,
    pipValuePerMicroLotEur: 0.0092,
    marginRequiredPerMicroLotAt30Eur: 8.55,
  },
];

export const SYMBOL_SPEC_MAP: Record<string, SymbolSpec> = Object.fromEntries(
  DEFAULT_SYMBOLS.map((s) => [s.symbol, s]),
);
