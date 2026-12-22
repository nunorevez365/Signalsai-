import React, { useState } from 'react';
import {
  Activity,
  Check,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  Save,
  Shield,
  Smartphone,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  CTRADER_AUTH_BASE_URL,
  CTRADER_ENDPOINTS,
  PROTO_OA_PAYLOAD_TYPE,
} from '../config/ctraderProtocol';
import type {
  CTraderCredentials,
  ConnectionMode,
  ConnectionState,
  DiagnosticLogEntry,
  MomentumMode,
  StrategyConfig,
} from '../types/trading';
import { PWAInstallButton } from './PWAControls';

interface SettingsViewProps {
  userEmail: string;
  isAdmin: boolean;
  hasUnsavedChanges: boolean;
  savingCloud: boolean;
  cloudSavedAt: number | null;
  cloudSaveError: string | null;
  mode: ConnectionMode;
  connectionState: ConnectionState;
  credentials: CTraderCredentials;
  strategyConfig: StrategyConfig;
  logs: DiagnosticLogEntry[];
  onChangeMode: (mode: ConnectionMode) => void;
  onChangeCredentials: (creds: CTraderCredentials) => void;
  onChangeStrategyConfig: (cfg: StrategyConfig) => void;
  onSaveCloudConfig: () => Promise<void>;
  onTestConnection: () => Promise<{ ok: boolean; summary: string }>;
  onRefreshToken: () => Promise<{ ok: boolean; error?: string; corsBlocked?: boolean }>;
  onExchangeOAuthCode: (
    rawCodeOrUrl: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearLogs: () => void;
  onSignOut: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  userEmail,
  isAdmin,
  hasUnsavedChanges,
  savingCloud,
  cloudSavedAt,
  cloudSaveError,
  mode,
  connectionState,
  credentials,
  strategyConfig,
  logs,
  onChangeMode,
  onChangeCredentials,
  onChangeStrategyConfig,
  onSaveCloudConfig,
  onTestConnection,
  onRefreshToken,
  onExchangeOAuthCode,
  onClearLogs,
  onSignOut,
}) => {
  const [showSecrets, setShowSecrets] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFeedback, setRefreshFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedAuthUrl, setCopiedAuthUrl] = useState(false);
  const [oauthCodeInput, setOauthCodeInput] = useState('');
  const [exchangingCode, setExchangingCode] = useState(false);
  const [exchangeFeedback, setExchangeFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const handleTest = async () => {
    const res = await onTestConnection();
    setTestFeedback({ ok: res.ok, text: res.summary });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshFeedback(null);
    const res = await onRefreshToken();
    setRefreshing(false);
    if (res.ok) {
      setRefreshFeedback({
        ok: true,
        text: 'Access Token renovado e sincronizado na tua conta privada.',
      });
    } else {
      setRefreshFeedback({
        ok: false,
        text: res.error || 'Não foi possível renovar o token.',
      });
    }
  };

  const handleExchangeCode = async () => {
    setExchangingCode(true);
    setExchangeFeedback(null);
    const res = await onExchangeOAuthCode(oauthCodeInput);
    setExchangingCode(false);
    if (res.ok) {
      setOauthCodeInput('');
      setExchangeFeedback({
        ok: true,
        text: 'Access Token e Refresh Token obtidos, guardados na tua conta Firebase e ligação iniciada!',
      });
    } else {
      setExchangeFeedback({
        ok: false,
        text: res.error || 'Não foi possível trocar o código OAuth.',
      });
    }
  };

  const needsLiveCredentials =
    mode !== 'simulator' &&
    (!credentials.clientId.trim() ||
      !credentials.clientSecret.trim() ||
      !credentials.accessToken.trim());

  const tradingAuthUrl = credentials.clientId.trim()
    ? `${CTRADER_AUTH_BASE_URL}?client_id=${encodeURIComponent(credentials.clientId.trim())}&redirect_uri=${encodeURIComponent('https://openapi.ctrader.com/apps/auth')}&scope=trading&product=web`
    : '';

  const copyTradingAuthUrl = async () => {
    if (!tradingAuthUrl) return;
    try {
      await navigator.clipboard.writeText(tradingAuthUrl);
      setCopiedAuthUrl(true);
      setTimeout(() => setCopiedAuthUrl(false), 1800);
    } catch {
      // ignore
    }
  };

  const savedTimeLabel = cloudSavedAt
    ? new Date(cloudSavedAt).toLocaleTimeString('pt-PT', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div className="space-y-5">
      {/* 0. Cloud Sync Banner for Private Per-User Isolation */}
      <section className="rounded-2xl border border-cyan-500/30 bg-[#121826] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
            <Cloud className="w-4 h-4 shrink-0" />
            <span className="truncate">
              Cofre Privado Firebase · {userEmail} {isAdmin ? '(Admin)' : '(Cliente)'}
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            As tuas credenciais cTrader e definições ficam guardadas de forma isolada apenas na tua conta. Quando entrares noutro telemóvel ou APK Android com o teu email, tudo carrega automaticamente. Outros utilizadores nunca veem estes dados.
          </p>
          {cloudSaveError && (
            <p className="text-xs text-rose-400">{cloudSaveError}</p>
          )}
          {!cloudSaveError && savedTimeLabel && !hasUnsavedChanges && (
            <p className="text-[11px] font-mono text-emerald-400">
              Sincronizado na nuvem às {savedTimeLabel}
            </p>
          )}
          {hasUnsavedChanges && (
            <p className="text-[11px] text-amber-300">
              Tens alterações por guardar na nuvem. Clica em &ldquo;Guardar na Minha Conta&rdquo;.
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={savingCloud}
          onClick={() => void onSaveCloudConfig()}
          className={`min-h-[46px] px-4 rounded-xl font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
            hasUnsavedChanges
              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              : 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
          }`}
        >
          <Save className="w-4 h-4" />
          <span>{savingCloud ? 'A guardar...' : 'Guardar na Minha Conta'}</span>
        </button>
      </section>

      {/* 1. cTrader Open API Mode & Credentials */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-100">
              Ligação cTrader Open API (Leitura + Envio Confirmado)
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Para enviar ordens diretamente quando clicas em &ldquo;Mandar Ordem&rdquo;, gera o Access Token com permissão <span className="font-mono text-cyan-300">scope=trading</span>. Nenhuma ordem é enviada sem a tua confirmação explícita.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            Estado:{' '}
            <strong
              className={
                connectionState === 'connected'
                  ? 'text-emerald-400'
                  : connectionState === 'error'
                    ? 'text-rose-400'
                    : 'text-cyan-300'
              }
            >
              {connectionState === 'connected'
                ? 'Ligado'
                : connectionState === 'connecting' || connectionState === 'authenticating'
                  ? 'A autenticar'
                  : connectionState === 'reconnecting'
                    ? 'A reconectar'
                    : connectionState === 'error'
                      ? 'Erro'
                      : 'Desligado'}
            </strong>
          </span>
        </div>

        {/* Mode Segmented Selector */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#0B0F17] p-1 border border-slate-800">
          {(
            [
              { id: 'simulator', label: 'Simulador' },
              { id: 'demo', label: 'Conta Demo' },
              { id: 'live', label: 'Conta Real' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeMode(item.id)}
              className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
                mode === item.id
                  ? item.id === 'live'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-400 font-mono">
          Endpoint ativo:{' '}
          <span className="text-slate-200">
            {mode === 'simulator'
              ? 'Motor Local Simulado (execução de teste + P&L ao vivo)'
              : CTRADER_ENDPOINTS[mode]}
          </span>
        </div>

        {/* Credentials Inputs */}
        <div className="space-y-3 pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
              <span>Credenciais cTrader Open API (privadas desta conta)</span>
            </span>
            <button
              type="button"
              onClick={() => setShowSecrets((v) => !v)}
              className="min-h-[36px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"
            >
              {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showSecrets ? 'Ocultar' : 'Mostrar'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-slate-400">Client ID (ID do cliente)</span>
              <input
                type="text"
                autoComplete="off"
                value={credentials.clientId}
                onChange={(e) =>
                  onChangeCredentials({ ...credentials, clientId: e.target.value })
                }
                placeholder="Cola o teu Client ID da Spotware"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Client Secret (Secreto)</span>
              <input
                type={showSecrets ? 'text' : 'password'}
                autoComplete="off"
                value={credentials.clientSecret}
                onChange={(e) =>
                  onChangeCredentials({ ...credentials, clientSecret: e.target.value })
                }
                placeholder="Cola o teu Client Secret"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Access Token (scope: trading)</span>
              <input
                type={showSecrets ? 'text' : 'password'}
                autoComplete="off"
                value={credentials.accessToken}
                onChange={(e) =>
                  onChangeCredentials({ ...credentials, accessToken: e.target.value })
                }
                placeholder="Cola um Access Token válido (scope=trading)"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs text-slate-400">Refresh Token (opcional)</span>
              <input
                type={showSecrets ? 'text' : 'password'}
                autoComplete="off"
                value={credentials.refreshToken}
                onChange={(e) =>
                  onChangeCredentials({ ...credentials, refreshToken: e.target.value })
                }
                placeholder="Token para renovação automática"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="text-xs text-slate-400">
                ID da Conta cTrader (opcional — se vazio, seleciona automaticamente)
              </span>
              <input
                type="text"
                value={credentials.preferredAccountId}
                onChange={(e) =>
                  onChangeCredentials({ ...credentials, preferredAccountId: e.target.value })
                }
                placeholder="Ex.: 9093108"
                className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </label>
          </div>

          {needsLiveCredentials && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3 text-xs text-amber-200 leading-relaxed">
              <strong>Falta preencher as credenciais para ligar à Conta {mode === 'live' ? 'Real' : 'Demo'}:</strong> cola o teu <strong>Client ID</strong>, <strong>Client Secret</strong> e <strong>Access Token</strong> (ou obtém o token abaixo via OAuth) e clica em <strong>Guardar na Minha Conta</strong>. Só precisas de fazer isto 1 vez — fica guardado apenas na tua conta Firebase privada e nunca vai para o GitHub.
            </div>
          )}

          {tradingAuthUrl && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3.5 space-y-3 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-cyan-200 leading-relaxed">
                  <strong>Obter Access Token (scope=trading):</strong> abre o link OAuth abaixo no browser, autoriza a tua conta cTrader e cola aqui o código <span className="font-mono">code=...</span> (ou o URL de retorno completo) — ou copia o token direto no Playground de <span className="font-mono">openapi.ctrader.com/apps</span>.
                </span>
                <button
                  type="button"
                  onClick={() => void copyTradingAuthUrl()}
                  className="min-h-[38px] px-3 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-cyan-500/25"
                >
                  {copiedAuthUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedAuthUrl ? 'Link Copiado' : 'Copiar Link OAuth'}</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  autoComplete="off"
                  value={oauthCodeInput}
                  onChange={(e) => setOauthCodeInput(e.target.value)}
                  placeholder="Cola aqui o código OAuth ou o URL completo (?code=...)"
                  className="flex-1 min-h-[42px] rounded-lg border border-cyan-500/30 bg-[#0B0F17] px-3 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={exchangingCode || !oauthCodeInput.trim()}
                  onClick={() => void handleExchangeCode()}
                  className="min-h-[42px] px-4 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
                >
                  {exchangingCode ? 'A trocar...' : 'Obter Token Automaticamente'}
                </button>
              </div>
              {exchangeFeedback && (
                <p className={exchangeFeedback.ok ? 'text-emerald-400' : 'text-amber-300'}>
                  {exchangeFeedback.text}
                </p>
              )}
            </div>
          )}

          {/* CORS & Refresh Token Notice */}
          <div className="rounded-xl border border-slate-800 bg-[#0B0F17]/80 p-3.5 space-y-2.5 text-xs text-slate-300">
            <p className="leading-relaxed">
              <strong className="text-cyan-300">Refresh Token &amp; CORS:</strong> No browser preview usa o proxy local abaixo (ou cola um Access Token manual). No <strong>APK nativo Android</strong> (<span className="font-mono">CapacitorHttp</span> ativo), a renovação corre diretamente sem CORS.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={credentials.useServerRefreshProxy}
                  onChange={(e) =>
                    onChangeCredentials({
                      ...credentials,
                      useServerRefreshProxy: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded accent-cyan-500"
                />
                <span className="text-xs text-slate-300">
                  Usar proxy local no browser preview para renovar token
                </span>
              </label>

              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                className="min-h-[40px] px-3.5 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-100 hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'A renovar...' : 'Renovar Access Token'}</span>
              </button>
            </div>
            {refreshFeedback && (
              <p className={refreshFeedback.ok ? 'text-emerald-400' : 'text-amber-300'}>
                {refreshFeedback.text}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleTest()}
              className="min-h-[46px] px-5 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs sm:text-sm hover:bg-cyan-400 active:scale-[0.99] transition inline-flex items-center gap-2"
            >
              <Activity className="w-4 h-4" />
              <span>Testar Ligação e Log de Diagnóstico</span>
            </button>
            {testFeedback && (
              <span
                className={`text-xs ${testFeedback.ok ? 'text-emerald-400' : 'text-rose-400'}`}
              >
                {testFeedback.text}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 2. Compact WebSocket Diagnostic Console */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#080C14] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Consola de Diagnóstico WebSocket ProtoOA
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[11px] font-mono text-slate-500">
              Auth:{PROTO_OA_PAYLOAD_TYPE.PROTO_OA_APPLICATION_AUTH_REQ} · NewOrder:{PROTO_OA_PAYLOAD_TYPE.PROTO_OA_NEW_ORDER_REQ} · Close:{PROTO_OA_PAYLOAD_TYPE.PROTO_OA_CLOSE_POSITION_REQ}
            </span>
            <button
              type="button"
              onClick={onClearLogs}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-800 text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar</span>
            </button>
          </div>
        </div>

        <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-800/80 bg-[#05080E] p-3 font-mono text-[11px] space-y-1.5">
          {logs.length === 0 ? (
            <div className="text-slate-500">Sem eventos registados. Toca em &ldquo;Testar Ligação&rdquo;.</div>
          ) : (
            logs.map((entry) => {
              const time = new Date(entry.timestamp).toLocaleTimeString('pt-PT', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              const levelColor =
                entry.level === 'SUCCESS'
                  ? 'text-emerald-400'
                  : entry.level === 'ERROR'
                    ? 'text-rose-400'
                    : entry.level === 'WARN'
                      ? 'text-amber-400'
                      : entry.level === 'PROTO'
                        ? 'text-cyan-400'
                        : 'text-slate-400';

              return (
                <div key={entry.id} className="leading-relaxed break-words">
                  <span className="text-slate-600 tabular-nums">[{time}]</span>{' '}
                  <span className={`font-semibold ${levelColor}`}>{entry.level}</span>{' '}
                  <span className="text-slate-300">{entry.message}</span>
                </div>
              );
            })
          )}
        </div>
        <p className="text-[11px] text-slate-500">
          Privacidade: Client Secret, Access Token e Refresh Token são automaticamente mascarados e nunca impressos na consola.
        </p>
      </section>

      {/* 3. Strategy Engine Parameters */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-bold text-slate-100">
              Motor Quantitativo e Filtros de Qualidade
            </h2>
          </div>
          <button
            type="button"
            disabled={savingCloud}
            onClick={() => void onSaveCloudConfig()}
            className="min-h-[38px] px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-cyan-300 hover:border-cyan-500/50 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingCloud ? 'A guardar...' : 'Guardar'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <label className="block">
            <span className="text-xs text-slate-400">Indicador de Momentum (M5)</span>
            <select
              value={strategyConfig.momentumMode}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  momentumMode: e.target.value as MomentumMode,
                })
              }
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="RSI_MACD">RSI (14) + MACD (12,26,9)</option>
              <option value="FISHER">Fisher Transform (10)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs text-slate-400">Confluência Mínima (0–100)</span>
            <input
              type="number"
              min="40"
              max="95"
              value={strategyConfig.minConfluenceScore}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  minConfluenceScore: Math.max(40, Math.min(95, Number(e.target.value) || 65)),
                })
              }
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-xs text-slate-400">Spread Máximo (% do SL)</span>
            <input
              type="number"
              min="5"
              max="30"
              value={strategyConfig.maxSpreadToSlPct}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  maxSpreadToSlPct: Math.max(5, Math.min(30, Number(e.target.value) || 15)),
                })
              }
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-xs text-slate-400">Esticamento Máx. (múltiplos ATR)</span>
            <input
              type="number"
              step="0.1"
              min="0.8"
              max="3.0"
              value={strategyConfig.maxStretchAtr}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  maxStretchAtr: Math.max(0.8, Math.min(3.0, Number(e.target.value) || 1.5)),
                })
              }
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-xs text-slate-400">Risco/Retorno Mínimo (1:X)</span>
            <input
              type="number"
              step="0.1"
              min="1.2"
              max="4.0"
              value={strategyConfig.minRiskReward}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  minRiskReward: Math.max(1.2, Math.min(4.0, Number(e.target.value) || 1.8)),
                })
              }
              className="mt-1 w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3 text-sm font-mono tabular-nums text-slate-100"
            />
          </label>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-slate-800/80 text-xs text-slate-200">
          <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[40px]">
            <span>Bloquear sinais fora das sessões de Londres e Nova Iorque (Hora de Lisboa)</span>
            <input
              type="checkbox"
              checked={strategyConfig.enforceSessionFilter}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  enforceSessionFilter: e.target.checked,
                })
              }
              className="w-4 h-4 accent-cyan-500"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[40px]">
            <span>Ativar explicação qualitativa em PT-PT com IA Gemini (nunca altera preços)</span>
            <input
              type="checkbox"
              checked={strategyConfig.aiExplanationEnabled}
              onChange={(e) =>
                onChangeStrategyConfig({
                  ...strategyConfig,
                  aiExplanationEnabled: e.target.checked,
                })
              }
              className="w-4 h-4 accent-cyan-500"
            />
          </label>
        </div>
      </section>

      {/* 4. Native Android APK Compilation Pipeline (Codemagic.io + GitHub Actions) */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-emerald-400" />
          <h2 className="text-base font-bold text-slate-100">
            Compilar APK Nativo Android (Codemagic.io Gratuito)
          </h2>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          O projeto usa o SDK Firebase Web dentro do Capacitor — por isso <strong>não precisas de nenhum ficheiro <span className="font-mono">google-services.json</span></strong>! Além disso, o teu Client Secret da cTrader nunca vai no código do GitHub (fica apenas no teu cofre Firebase privado).
        </p>

        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 text-xs text-emerald-100 space-y-1.5">
          <div className="font-semibold text-emerald-300">
            Compilar grátis no Codemagic.io em 3 passos (sem problemas no GitHub):
          </div>
          <ol className="list-decimal list-inside space-y-1 text-emerald-100/90">
            <li>Envia este projeto para um repositório <strong>privado</strong> no GitHub (se o GitHub bloquear <code>firebase-applet-config.json</code>, remove-o do repo e cola o conteúdo na variável <code>FIREBASE_APPLET_CONFIG_JSON</code> do Codemagic — o <code>codemagic.yaml</code> cria-o automaticamente na compilação).</li>
            <li>No <strong>codemagic.io</strong>, liga o repositório GitHub e escolhe o workflow <strong>SignalsAI Android APK (Gratuito)</strong>.</li>
            <li>Clica em <strong>Start new build</strong> e descarrega o ficheiro <code>app-debug.apk</code> para instalar no Android.</li>
          </ol>
        </div>

        <PWAInstallButton />

        <div className="rounded-xl border border-slate-800 bg-[#0B0F17] p-3 text-[11px] font-mono text-slate-400 space-y-1">
          <div className="text-slate-300 font-sans font-semibold mb-1">
            Ou compilar APK localmente no PC:
          </div>
          <div>bash scripts/build-android.sh</div>
          <div className="text-slate-500"># Saída: android/app/build/outputs/apk/debug/app-debug.apk</div>
        </div>
      </section>

      {/* 5. Account & Session */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-100">Sessão Ativa</div>
          <div className="text-xs font-mono text-slate-400 truncate mt-0.5">
            {userEmail} · {isAdmin ? 'Administrador' : 'Cliente Aprovado'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="min-h-[44px] px-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs font-semibold hover:bg-rose-500/20 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <LogOut className="w-4 h-4" />
          <span>Terminar Sessão</span>
        </button>
      </section>
    </div>
  );
};
