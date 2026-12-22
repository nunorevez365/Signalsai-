import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  BookOpen,
  CandlestickChart as ChartIcon,
  LogOut,
  Radar,
  Settings,
  Shield,
} from 'lucide-react';
import { DEFAULT_SYMBOLS } from './config/ctraderProtocol';
import { getLisbonSessionInfo } from './engine/sessionFilter';
import { evaluateSymbolSignal } from './engine/strategyEngine';
import { OperationType, auth, db, handleFirestoreError } from './firebase';
import { CTraderClient } from './services/ctraderClient';
import {
  DEFAULT_CREDENTIALS,
  DEFAULT_PROTECTION_CONFIG,
  DEFAULT_STRATEGY_CONFIG,
} from './services/storage';
import {
  addUserTrade,
  deleteUserTrade,
  ensureUserProfile,
  loadPrivateTradingConfig,
  loadUserTrades,
  savePrivateTradingConfig,
} from './services/userStore';
import type { UserProfile } from './services/userStore';
import type {
  AIExplanation,
  CTraderAccountInfo,
  CTraderCredentials,
  Candle,
  ConnectionMode,
  ConnectionState,
  DailyProtectionConfig,
  DailyProtectionState,
  DiagnosticLogEntry,
  ManualTradeLog,
  MarketQuote,
  OpenPosition,
  OrderExecutionRequest,
  OrderExecutionResult,
  StrategyConfig,
  Timeframe,
  TradingSignal,
} from './types/trading';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthScreen, PendingAccessScreen } from './components/AuthGate';
import { JournalView } from './components/JournalView';
import { MarketsView } from './components/MarketsView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { SettingsView } from './components/SettingsView';
import { SignalDetailModal } from './components/SignalDetailModal';
import { SignalsView } from './components/SignalsView';

type AppTab = 'signals' | 'markets' | 'journal' | 'settings' | 'admin';

const LOGO_PATH = '/assets/aistudio/1797931529290_307dc32c.jpg';

function readScopedLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeScopedLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [activeTab, setActiveTab] = useState<AppTab>('signals');

  // Firebase Auth & Approval Gate state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authProfileError, setAuthProfileError] = useState<string | null>(null);
  const pendingDisplayNameRef = useRef<string | undefined>(undefined);

  // Per-user isolated configuration (loaded from Firestore /users/{uid}/private/config)
  const [loadedConfigUid, setLoadedConfigUid] = useState<string | null>(null);
  const [mode, setMode] = useState<ConnectionMode>('simulator');
  const [credentials, setCredentials] = useState<CTraderCredentials>(DEFAULT_CREDENTIALS);
  const [strategyConfig, setStrategyConfig] = useState<StrategyConfig>(DEFAULT_STRATEGY_CONFIG);
  const [protectionConfig, setProtectionConfig] = useState<DailyProtectionConfig>(
    DEFAULT_PROTECTION_CONFIG,
  );
  const [tradeLogs, setTradeLogs] = useState<ManualTradeLog[]>([]);
  const [manualUnlockDate, setManualUnlockDate] = useState<string>('');
  const [signalsTakenMap, setSignalsTakenMap] = useState<Record<string, number>>({});

  // Cloud sync status
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [cloudSavedAt, setCloudSavedAt] = useState<number | null>(null);
  const [cloudSaveError, setCloudSaveError] = useState<string | null>(null);

  // Live market & connection state
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [accountInfo, setAccountInfo] = useState<CTraderAccountInfo>({
    accountId: '9093108',
    brokerName: 'Fusion Markets cTrader · Simulador',
    currency: 'EUR',
    balance: DEFAULT_PROTECTION_CONFIG.accountBalanceEur,
    leverage: DEFAULT_PROTECTION_CONFIG.leverage,
    isLive: false,
    mode: 'simulator',
  });
  const [quotes, setQuotes] = useState<Record<string, MarketQuote>>({});
  const [candlesBySymbol, setCandlesBySymbol] = useState<
    Record<string, Partial<Record<Timeframe, Candle[]>>>
  >({});
  const [positions, setPositions] = useState<OpenPosition[]>([]);
  const [logs, setLogs] = useState<DiagnosticLogEntry[]>([]);
  const [lastScanAt, setLastScanAt] = useState<number>(() => Date.now());
  const [selectedSignalSymbol, setSelectedSignalSymbol] = useState<string | null>(null);
  const [aiCache, setAiCache] = useState<Record<string, AIExplanation>>({});

  const clientRef = useRef<CTraderClient | null>(null);
  const activeUidRef = useRef<string | null>(null);

  const isApprovedAccess =
    Boolean(userProfile) &&
    (userProfile?.role === 'admin' || userProfile?.status === 'approved');
  const isAdmin = userProfile?.role === 'admin';

  useEffect(() => {
    const timer = setTimeout(() => setShowSplash(false), 750);
    return () => clearTimeout(timer);
  }, []);

  // 1. Firebase Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      activeUidRef.current = user?.uid ?? null;
      setAuthReady(true);

      if (!user) {
        // Strict isolation reset on sign-out so next user never inherits previous account's credentials or state
        clientRef.current?.disconnect(false);
        clientRef.current = null;
        setUserProfile(null);
        setProfileLoading(false);
        setAuthProfileError(null);
        setLoadedConfigUid(null);
        setMode('simulator');
        setCredentials(DEFAULT_CREDENTIALS);
        setStrategyConfig(DEFAULT_STRATEGY_CONFIG);
        setProtectionConfig(DEFAULT_PROTECTION_CONFIG);
        setTradeLogs([]);
        setManualUnlockDate('');
        setSignalsTakenMap({});
        setPositions([]);
        setLogs([]);
        setAiCache({});
        setSelectedSignalSymbol(null);
        setHasUnsavedChanges(false);
        setCloudSavedAt(null);
        setCloudSaveError(null);
        setActiveTab('signals');
      }
    });
    return () => unsub();
  }, []);

  // 2. Ensure /users/{uid} profile + real-time approval status listener
  useEffect(() => {
    if (!firebaseUser) return;
    let cancelled = false;
    let unsubProfile: (() => void) | null = null;

    setProfileLoading(true);
    setAuthProfileError(null);

    const bootstrap = async () => {
      try {
        const ensured = await ensureUserProfile(
          firebaseUser,
          pendingDisplayNameRef.current,
        );
        pendingDisplayNameRef.current = undefined;
        if (cancelled) return;
        setUserProfile(ensured);
        setProfileLoading(false);

        const userRef = doc(db, 'users', firebaseUser.uid);
        unsubProfile = onSnapshot(
          userRef,
          (snap) => {
            if (cancelled) return;
            if (snap.exists()) {
              setUserProfile(snap.data() as UserProfile);
            }
          },
          (err) => {
            if (cancelled) return;
            try {
              handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
            } catch (wrapped) {
              setAuthProfileError(
                wrapped instanceof Error ? wrapped.message : 'Erro ao sincronizar perfil.',
              );
            }
          },
        );
      } catch (err: unknown) {
        if (cancelled) return;
        setProfileLoading(false);
        setAuthProfileError(
          err instanceof Error ? err.message : 'Erro ao carregar perfil de utilizador.',
        );
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
      unsubProfile?.();
    };
  }, [firebaseUser]);

  // 3. Load private per-user Firestore config & trades ONLY after approved access
  useEffect(() => {
    if (!firebaseUser || !isApprovedAccess) {
      if (clientRef.current) {
        clientRef.current.disconnect(false);
        clientRef.current = null;
      }
      return;
    }

    const uid = firebaseUser.uid;
    if (loadedConfigUid === uid) return;

    let cancelled = false;

    const loadUserWorkspace = async () => {
      try {
        const [privateCfg, userTrades] = await Promise.all([
          loadPrivateTradingConfig(uid),
          loadUserTrades(uid),
        ]);
        if (cancelled) return;

        const nextMode = privateCfg?.mode ?? 'simulator';
        const nextCreds = privateCfg?.credentials ?? { ...DEFAULT_CREDENTIALS };
        const nextStrategy = privateCfg?.strategyConfig ?? { ...DEFAULT_STRATEGY_CONFIG };
        const nextProtection = privateCfg?.protectionConfig ?? {
          ...DEFAULT_PROTECTION_CONFIG,
        };

        setMode(nextMode);
        setCredentials(nextCreds);
        setStrategyConfig(nextStrategy);
        setProtectionConfig(nextProtection);
        setTradeLogs(userTrades);
        setManualUnlockDate(readScopedLocal<string>(`signalsai_unlock_${uid}`, ''));
        setSignalsTakenMap(
          readScopedLocal<Record<string, number>>(`signalsai_taken_${uid}`, {}),
        );
        setHasUnsavedChanges(false);
        setCloudSaveError(null);
        setCloudSavedAt(privateCfg ? Date.now() : null);
        setLoadedConfigUid(uid);

        // Initialize cTrader client cleanly with THIS user's isolated config
        clientRef.current?.disconnect(false);
        const client = new CTraderClient({
          onStatusChange: (status) => setConnectionState(status),
          onAccountUpdate: (acct) => {
            setAccountInfo(acct);
            if (acct.balance > 0 && acct.mode !== 'simulator') {
              setProtectionConfig((prev) => ({
                ...prev,
                accountBalanceEur: acct.balance,
                leverage: acct.leverage || prev.leverage,
              }));
            }
          },
          onQuoteUpdate: (quote) => {
            setQuotes((prev) => ({ ...prev, [quote.symbol]: quote }));
            setLastScanAt(quote.updatedAt);
          },
          onCandlesUpdate: (symbol, tf, candles) => {
            setCandlesBySymbol((prev) => ({
              ...prev,
              [symbol]: {
                ...(prev[symbol] ?? {}),
                [tf]: candles,
              },
            }));
          },
          onPositionsUpdate: (nextPositions) => {
            setPositions(nextPositions);
          },
          onPositionClosed: (closed) => {
            const logData: Omit<ManualTradeLog, 'id'> = {
              dateLisbon: getLisbonSessionInfo().dateLisbon,
              timestamp: Date.now(),
              symbol: closed.symbol,
              direction: closed.direction,
              lot: closed.lot,
              entryPrice: closed.entryPrice,
              exitPrice: closed.exitPrice,
              pnlEur: closed.pnlEur,
              pips: closed.pips,
              outcome:
                closed.pnlEur > 0 ? 'WIN' : closed.pnlEur < 0 ? 'LOSS' : 'BREAKEVEN',
              notes:
                closed.reason === 'TAKE_PROFIT'
                  ? 'Fecho automático em Take Profit'
                  : closed.reason === 'STOP_LOSS'
                    ? 'Fecho automático em Stop Loss'
                    : 'Fecho manual pelo utilizador',
            };
            const currentUid = activeUidRef.current;
            if (currentUid) {
              void addUserTrade(currentUid, logData)
                .then((saved) => setTradeLogs((prev) => [saved, ...prev]))
                .catch(() => {
                  const fallback: ManualTradeLog = {
                    ...logData,
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  };
                  setTradeLogs((prev) => [fallback, ...prev]);
                });
            }
          },
          onLog: (entry) => {
            setLogs((prev) => [entry, ...prev].slice(0, 120));
          },
        });

        clientRef.current = client;
        client.setWatchedSymbols(nextStrategy.watchedSymbols);
        client.connect(
          nextMode,
          nextCreds,
          nextProtection.accountBalanceEur,
          nextProtection.leverage,
        );
      } catch (err: unknown) {
        if (cancelled) return;
        setCloudSaveError(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar configuração privada na nuvem.',
        );
      }
    };

    void loadUserWorkspace();

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, isApprovedAccess, loadedConfigUid]);

  // Cleanup cTrader socket on full unmount
  useEffect(() => {
    return () => {
      clientRef.current?.disconnect(false);
    };
  }, []);

  // Persist user-scoped daily unlock & signals counter locally (non-sensitive UI state)
  useEffect(() => {
    if (!firebaseUser) return;
    writeScopedLocal(`signalsai_unlock_${firebaseUser.uid}`, manualUnlockDate);
  }, [firebaseUser, manualUnlockDate]);

  useEffect(() => {
    if (!firebaseUser) return;
    writeScopedLocal(`signalsai_taken_${firebaseUser.uid}`, signalsTakenMap);
  }, [firebaseUser, signalsTakenMap]);

  // Keep simulated account balance aligned with user's configured banca
  useEffect(() => {
    if (mode === 'simulator') {
      setAccountInfo((prev) => ({
        ...prev,
        balance: protectionConfig.accountBalanceEur,
        leverage: protectionConfig.leverage,
      }));
    }
  }, [mode, protectionConfig.accountBalanceEur, protectionConfig.leverage]);

  // Explicit Cloud Save handler (saves to private Firestore + connects immediately if credentials are ready)
  const handleSaveCloudConfig = useCallback(async () => {
    if (!firebaseUser) return;
    setSavingCloud(true);
    setCloudSaveError(null);
    try {
      await savePrivateTradingConfig(firebaseUser.uid, {
        mode,
        credentials,
        strategyConfig,
        protectionConfig,
      });
      setHasUnsavedChanges(false);
      setCloudSavedAt(Date.now());

      if (
        mode === 'simulator' ||
        (credentials.clientId.trim() &&
          credentials.clientSecret.trim() &&
          credentials.accessToken.trim())
      ) {
        clientRef.current?.setWatchedSymbols(strategyConfig.watchedSymbols);
        clientRef.current?.connect(
          mode,
          credentials,
          protectionConfig.accountBalanceEur,
          protectionConfig.leverage,
        );
      }
    } catch (err: unknown) {
      setCloudSaveError(
        err instanceof Error ? err.message : 'Não foi possível guardar na nuvem.',
      );
    } finally {
      setSavingCloud(false);
    }
  }, [firebaseUser, mode, credentials, strategyConfig, protectionConfig]);

  const handleChangeMode = useCallback(
    (nextMode: ConnectionMode) => {
      setMode(nextMode);
      setHasUnsavedChanges(true);
      setPositions([]);
      clientRef.current?.setWatchedSymbols(strategyConfig.watchedSymbols);
      if (
        nextMode === 'simulator' ||
        (credentials.clientId.trim() &&
          credentials.clientSecret.trim() &&
          credentials.accessToken.trim())
      ) {
        clientRef.current?.connect(
          nextMode,
          credentials,
          protectionConfig.accountBalanceEur,
          protectionConfig.leverage,
        );
      } else {
        clientRef.current?.disconnect(false);
      }
    },
    [
      credentials,
      protectionConfig.accountBalanceEur,
      protectionConfig.leverage,
      strategyConfig.watchedSymbols,
    ],
  );

  const handleChangeCredentials = useCallback((nextCreds: CTraderCredentials) => {
    setCredentials(nextCreds);
    setHasUnsavedChanges(true);
  }, []);

  const handleChangeStrategyConfig = useCallback((nextCfg: StrategyConfig) => {
    setStrategyConfig(nextCfg);
    setHasUnsavedChanges(true);
  }, []);

  // Debounced cloud sync when user edits Daily Protection in Journal tab
  const protectionSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleUpdateProtectionConfig = useCallback(
    (nextProtection: DailyProtectionConfig) => {
      setProtectionConfig(nextProtection);
      if (!firebaseUser || loadedConfigUid !== firebaseUser.uid) return;
      if (protectionSaveTimerRef.current) {
        clearTimeout(protectionSaveTimerRef.current);
      }
      protectionSaveTimerRef.current = setTimeout(() => {
        void savePrivateTradingConfig(firebaseUser.uid, {
          mode,
          credentials,
          strategyConfig,
          protectionConfig: nextProtection,
        })
          .then(() => {
            setCloudSavedAt(Date.now());
          })
          .catch(() => {
            setHasUnsavedChanges(true);
          });
      }, 1600);
    },
    [firebaseUser, loadedConfigUid, mode, credentials, strategyConfig],
  );

  useEffect(() => {
    return () => {
      if (protectionSaveTimerRef.current) {
        clearTimeout(protectionSaveTimerRef.current);
      }
    };
  }, []);

  const signals = useMemo<TradingSignal[]>(() => {
    const result: TradingSignal[] = [];
    for (const spec of DEFAULT_SYMBOLS) {
      if (!strategyConfig.watchedSymbols.includes(spec.symbol)) continue;
      const sig = evaluateSymbolSignal(
        spec.symbol,
        quotes[spec.symbol],
        candlesBySymbol[spec.symbol] ?? {},
        strategyConfig,
        protectionConfig,
        mode,
      );
      if (sig) {
        if (aiCache[sig.id]) {
          sig.aiExplanation = aiCache[sig.id];
        }
        result.push(sig);
      }
    }
    return result;
  }, [quotes, candlesBySymbol, strategyConfig, protectionConfig, mode, aiCache]);

  const signalsBySymbol = useMemo(() => {
    const map: Record<string, TradingSignal> = {};
    for (const s of signals) {
      map[s.symbol] = s;
    }
    return map;
  }, [signals]);

  const selectedSignal = selectedSignalSymbol ? signalsBySymbol[selectedSignalSymbol] ?? null : null;

  const protectionState = useMemo<DailyProtectionState>(() => {
    const todayLisbon = getLisbonSessionInfo().dateLisbon;
    const todayTrades = tradeLogs.filter((t) => t.dateLisbon === todayLisbon);
    const pnlTodayEur = Number(
      todayTrades.reduce((acc, t) => acc + t.pnlEur, 0).toFixed(2),
    );
    const tradesCountToday = todayTrades.length;
    const signalsTakenToday = signalsTakenMap[todayLisbon] ?? 0;

    let pauseReason: DailyProtectionState['pauseReason'] = 'NONE';
    if (pnlTodayEur >= protectionConfig.dailyTargetEur) {
      pauseReason = 'STOP_WIN';
    } else if (pnlTodayEur <= -Math.abs(protectionConfig.dailyStopLossEur)) {
      pauseReason = 'STOP_LOSS';
    } else if (
      Math.max(tradesCountToday, signalsTakenToday) >= protectionConfig.maxDailySignals
    ) {
      pauseReason = 'MAX_SIGNALS';
    }

    const manuallyUnlocked = manualUnlockDate === todayLisbon;
    return {
      dateLisbon: todayLisbon,
      pnlTodayEur,
      tradesCountToday,
      signalsTakenToday,
      pauseReason,
      manuallyUnlocked,
    };
  }, [tradeLogs, signalsTakenMap, protectionConfig, manualUnlockDate]);

  const scannerPaused =
    protectionState.pauseReason !== 'NONE' && !protectionState.manuallyUnlocked;

  const handleAddTradeLog = useCallback(
    (log: Omit<ManualTradeLog, 'id'>) => {
      if (!firebaseUser) return;
      void addUserTrade(firebaseUser.uid, log)
        .then((saved) => {
          setTradeLogs((prev) => [saved, ...prev]);
        })
        .catch(() => {
          const fallback: ManualTradeLog = {
            ...log,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          };
          setTradeLogs((prev) => [fallback, ...prev]);
        });
    },
    [firebaseUser],
  );

  const handleDeleteTradeLog = useCallback(
    (id: string) => {
      if (!firebaseUser) return;
      setTradeLogs((prev) => prev.filter((item) => item.id !== id));
      void deleteUserTrade(firebaseUser.uid, id).catch(() => {
        // Ignore if local fallback id
      });
    },
    [firebaseUser],
  );

  const handleExecuteOrder = useCallback(
    async (req: OrderExecutionRequest): Promise<OrderExecutionResult> => {
      if (!clientRef.current) {
        return { ok: false, message: 'Cliente cTrader não inicializado.' };
      }
      const res = await clientRef.current.sendMarketOrder(req);
      if (res.ok) {
        const today = getLisbonSessionInfo().dateLisbon;
        setSignalsTakenMap((prev) => ({
          ...prev,
          [today]: (prev[today] ?? 0) + 1,
        }));
      }
      return res;
    },
    [],
  );

  const handleClosePosition = useCallback(async (positionId: number) => {
    if (!clientRef.current) return;
    await clientRef.current.closePosition(positionId);
  }, []);

  const handleUnlockScanner = useCallback(() => {
    setManualUnlockDate(getLisbonSessionInfo().dateLisbon);
  }, []);

  const handleRescan = useCallback(() => {
    setLastScanAt(Date.now());
    if (mode === 'simulator') {
      clientRef.current?.connect(
        'simulator',
        credentials,
        protectionConfig.accountBalanceEur,
        protectionConfig.leverage,
      );
    } else {
      void clientRef.current?.reconcilePositions();
    }
  }, [mode, credentials, protectionConfig.accountBalanceEur, protectionConfig.leverage]);

  const handleTestConnection = useCallback(async () => {
    if (!clientRef.current) {
      return { ok: false, summary: 'Cliente cTrader não inicializado.' };
    }
    clientRef.current.setWatchedSymbols(strategyConfig.watchedSymbols);
    return clientRef.current.testConnection(
      mode,
      credentials,
      protectionConfig.accountBalanceEur,
      protectionConfig.leverage,
    );
  }, [
    mode,
    credentials,
    protectionConfig.accountBalanceEur,
    protectionConfig.leverage,
    strategyConfig.watchedSymbols,
  ]);

  const handleRefreshToken = useCallback(async () => {
    if (!clientRef.current) return { ok: false, error: 'Cliente indisponível.' };
    const res = await clientRef.current.refreshAccessToken(credentials);
    if (res.ok && res.accessToken) {
      const updatedCreds: CTraderCredentials = {
        ...credentials,
        accessToken: res.accessToken,
        refreshToken: res.refreshToken || credentials.refreshToken,
      };
      setCredentials(updatedCreds);
      if (firebaseUser) {
        try {
          await savePrivateTradingConfig(firebaseUser.uid, {
            mode,
            credentials: updatedCreds,
            strategyConfig,
            protectionConfig,
          });
          setHasUnsavedChanges(false);
          setCloudSavedAt(Date.now());
        } catch {
          setHasUnsavedChanges(true);
        }
      }
    }
    return res;
  }, [credentials, firebaseUser, mode, strategyConfig, protectionConfig]);

  const handleExchangeOAuthCode = useCallback(
    async (rawCodeOrUrl: string) => {
      if (!clientRef.current) return { ok: false, error: 'Cliente indisponível.' };
      const res = await clientRef.current.exchangeAuthorizationCode(
        credentials,
        rawCodeOrUrl,
      );
      if (res.ok && res.accessToken) {
        const updatedCreds: CTraderCredentials = {
          ...credentials,
          accessToken: res.accessToken,
          refreshToken: res.refreshToken || credentials.refreshToken,
        };
        setCredentials(updatedCreds);
        if (firebaseUser) {
          try {
            await savePrivateTradingConfig(firebaseUser.uid, {
              mode,
              credentials: updatedCreds,
              strategyConfig,
              protectionConfig,
            });
            setHasUnsavedChanges(false);
            setCloudSavedAt(Date.now());
          } catch {
            setHasUnsavedChanges(true);
          }
        }
        if (mode !== 'simulator') {
          clientRef.current.setWatchedSymbols(strategyConfig.watchedSymbols);
          clientRef.current.connect(
            mode,
            updatedCreds,
            protectionConfig.accountBalanceEur,
            protectionConfig.leverage,
          );
        }
      }
      return res;
    },
    [credentials, firebaseUser, mode, strategyConfig, protectionConfig],
  );

  const handleSaveAiExplanation = useCallback((signalId: string, explanation: AIExplanation) => {
    setAiCache((prev) => ({ ...prev, [signalId]: explanation }));
  }, []);

  const handleSignOut = useCallback(async () => {
    clientRef.current?.disconnect(false);
    await signOut(auth);
  }, []);

  const activeSignalsCount = useMemo(
    () => signals.filter((s) => s.status === 'ACTIVE').length,
    [signals],
  );

  // --- AUTH & APPROVAL GATES ---
  if (!authReady || showSplash) {
    return (
      <div
        className="min-h-dvh flex flex-col items-center justify-center bg-[#0B0F17] text-slate-100"
        aria-label="A iniciar SignalsAI"
      >
        <img
          src={LOGO_PATH}
          alt="Logótipo SignalsAI"
          referrerPolicy="no-referrer"
          className="w-48 h-48 object-contain rounded-3xl"
        />
        <p className="mt-4 text-xs text-slate-400 tracking-wide">
          Análise Quantitativa · Execução Confirmada cTrader
        </p>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthScreen
        onRegisteredName={(name) => {
          pendingDisplayNameRef.current = name;
        }}
      />
    );
  }

  if (profileLoading || (!userProfile && !authProfileError)) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#0B0F17] text-slate-100 p-4">
        <img
          src={LOGO_PATH}
          alt="SignalsAI"
          referrerPolicy="no-referrer"
          className="w-20 h-20 rounded-2xl object-cover border border-slate-800"
        />
        <p className="mt-4 text-xs text-slate-400">
          A verificar permissões da conta {firebaseUser.email}...
        </p>
      </div>
    );
  }

  if (authProfileError || !userProfile) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#0B0F17] text-slate-100 p-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-[#121826] p-6 space-y-4 text-center">
          <h1 className="text-base font-bold text-rose-300">
            Erro ao Validar Conta
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {authProfileError || 'Não foi possível carregar o perfil de utilizador.'}
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[44px] rounded-xl bg-slate-800 text-slate-100 text-xs font-semibold hover:bg-slate-700"
          >
            Terminar Sessão e Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  if (!isApprovedAccess) {
    return <PendingAccessScreen profile={userProfile} />;
  }

  const navItems: Array<{
    id: AppTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'signals', label: 'Sinais', icon: Radar },
    { id: 'markets', label: 'Mercados', icon: ChartIcon },
    { id: 'journal', label: 'Diário', icon: BookOpen },
    { id: 'settings', label: 'Definições', icon: Settings },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin', icon: Shield }] : []),
  ];

  const modeLabel =
    mode === 'simulator' ? 'Simulador' : mode === 'demo' ? 'Demo cTrader' : 'Real cTrader';

  return (
    <div className="min-h-dvh bg-[#0B0F17] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-800/90 bg-[#0D121D] p-5 justify-between sticky top-0 h-dvh">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <img
              src={LOGO_PATH}
              alt="SignalsAI"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-slate-800"
            />
            <span className="text-lg font-bold tracking-tight whitespace-nowrap">
              <span className="text-white">Signals</span>
              <span className="text-emerald-400">AI</span>
            </span>
          </div>

          <nav className="space-y-1" aria-label="Navegação principal">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isCurrent = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                    isCurrent
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                  }`}
                >
                  <span className="inline-flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'signals' && activeSignalsCount > 0 && !scannerPaused && (
                    <span className="font-mono text-xs tabular-nums text-emerald-400 font-semibold">
                      {activeSignalsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-slate-800/80">
          <div className="space-y-1 text-xs">
            <div className="text-slate-400">{modeLabel}</div>
            <div className="flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-base font-bold text-slate-100">
                €{accountInfo.balance.toFixed(2)}
              </span>
              <span className="text-slate-500">1:{accountInfo.leverage}</span>
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              Conta {accountInfo.accountId} · {positions.length} aberta(s)
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-slate-300 truncate">
                {userProfile.email}
              </div>
              <div className="text-[10px] text-emerald-400 font-semibold">
                {isAdmin ? 'Administrador' : 'Cliente Aprovado'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Terminar Sessão"
              aria-label="Terminar Sessão"
              className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-800 flex items-center justify-center text-slate-400 hover:text-rose-400 hover:border-rose-500/40 shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <PWAInstallButton />
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden sticky top-0 z-30 h-[54px] px-4 pt-safe border-b border-slate-800/90 bg-[#0B0F17]/95 backdrop-blur-md flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={LOGO_PATH}
              alt="SignalsAI"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-slate-800"
            />
            <span className="text-base font-bold tracking-tight whitespace-nowrap">
              <span className="text-white">Signals</span>
              <span className="text-emerald-400">AI</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="text-right font-mono tabular-nums leading-tight">
              <div className="text-xs font-bold text-slate-100">
                €{accountInfo.balance.toFixed(2)}
              </div>
              <div className="text-[10px] font-sans text-slate-400 truncate max-w-[100px]">
                {modeLabel}
              </div>
            </div>
            <PWAInstallButton compact />
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 lg:pb-8">
          {activeTab === 'signals' && (
            <SignalsView
              signals={signals}
              positions={positions}
              protectionConfig={protectionConfig}
              protectionState={protectionState}
              scannerPaused={scannerPaused}
              onUnlockScanner={handleUnlockScanner}
              onRescan={handleRescan}
              onSelectSignal={(sig) => setSelectedSignalSymbol(sig.symbol)}
              onClosePosition={handleClosePosition}
              lastScanAt={lastScanAt}
            />
          )}

          {activeTab === 'markets' && (
            <MarketsView
              quotes={quotes}
              candlesBySymbol={candlesBySymbol}
              signalsBySymbol={signalsBySymbol}
              protectionConfig={protectionConfig}
              onInspectSignal={(sig) => setSelectedSignalSymbol(sig.symbol)}
            />
          )}

          {activeTab === 'journal' && (
            <JournalView
              protectionConfig={protectionConfig}
              onUpdateProtectionConfig={handleUpdateProtectionConfig}
              tradeLogs={tradeLogs}
              onAddTradeLog={handleAddTradeLog}
              onDeleteTradeLog={handleDeleteTradeLog}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              userEmail={userProfile.email}
              isAdmin={isAdmin}
              hasUnsavedChanges={hasUnsavedChanges}
              savingCloud={savingCloud}
              cloudSavedAt={cloudSavedAt}
              cloudSaveError={cloudSaveError}
              mode={mode}
              connectionState={connectionState}
              credentials={credentials}
              strategyConfig={strategyConfig}
              logs={logs}
              onChangeMode={handleChangeMode}
              onChangeCredentials={handleChangeCredentials}
              onChangeStrategyConfig={handleChangeStrategyConfig}
              onSaveCloudConfig={handleSaveCloudConfig}
              onTestConnection={handleTestConnection}
              onRefreshToken={handleRefreshToken}
              onExchangeOAuthCode={handleExchangeOAuthCode}
              onClearLogs={() => setLogs([])}
              onSignOut={handleSignOut}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminPanelView currentUser={firebaseUser} />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/90 bg-[#0D121D]/95 backdrop-blur-md pb-safe"
        aria-label="Navegação inferior"
      >
        <div className={`grid h-[60px] ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isCurrent = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors ${
                  isCurrent ? 'text-cyan-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Signal Order Execution Confirmation Modal */}
      {selectedSignal && (
        <SignalDetailModal
          signal={selectedSignal}
          mode={mode}
          candlesByTf={candlesBySymbol[selectedSignal.symbol] ?? {}}
          aiEnabled={strategyConfig.aiExplanationEnabled}
          scannerPaused={scannerPaused}
          onClose={() => setSelectedSignalSymbol(null)}
          onExecuteOrder={handleExecuteOrder}
          onSaveAiExplanation={handleSaveAiExplanation}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
