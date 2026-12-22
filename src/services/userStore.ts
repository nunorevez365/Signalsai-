import type { User } from 'firebase/auth';
import { EmailAuthProvider, linkWithCredential } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ADMIN_EMAIL, OperationType, db, handleFirestoreError } from '../firebase';
import type {
  CTraderCredentials,
  ConnectionMode,
  DailyProtectionConfig,
  ManualTradeLog,
  StrategyConfig,
} from '../types/trading';
import {
  DEFAULT_CREDENTIALS,
  DEFAULT_PROTECTION_CONFIG,
  DEFAULT_STRATEGY_CONFIG,
} from './storage';

export type UserRole = 'admin' | 'client';
export type UserApprovalStatus = 'pending' | 'approved' | 'suspended';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserApprovalStatus;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PersistedUserConfig {
  mode: ConnectionMode;
  credentials: CTraderCredentials;
  strategyConfig: StrategyConfig;
  protectionConfig: DailyProtectionConfig;
}

function clampStr(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampNum(val: number, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function isVerifiedBootstrapAdmin(user: User): boolean {
  return (
    (user.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified === true
  );
}

/**
 * Garante que existe um perfil /users/{uid}.
 * - Se for nuno.revez@gmail.com verificado (Google) ou já estiver em /admins/{uid}, cria/mantém role='admin' e status='approved'.
 * - Para qualquer novo cliente, cria role='client' e status='pending' até aprovação do Admin.
 */
export async function ensureUserProfile(
  user: User,
  displayNameOverride?: string,
): Promise<UserProfile> {
  const uid = user.uid;
  const email = clampStr(user.email || `${uid}@signalsai.local`, 254);
  const userPath = `users/${uid}`;

  // 1. Check if user is trusted admin
  let isAdminAccount = isVerifiedBootstrapAdmin(user);
  if (!isAdminAccount) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) {
        isAdminAccount = true;
      }
    } catch {
      // Non-admin or no record yet
    }
  } else {
    // Ensure /admins/{uid} exists so later Email+Password logins with same UID stay Admin!
    try {
      const adminRef = doc(db, 'admins', uid);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${uid}`);
    }
  }

  // 2. Read existing profile
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      // Upgrade verified admin if profile was previously created before admin link
      if (isAdminAccount && (existing.role !== 'admin' || existing.status !== 'approved')) {
        await updateDoc(userRef, {
          role: 'admin',
          status: 'approved',
          updatedAt: serverTimestamp(),
        });
        return { ...existing, role: 'admin', status: 'approved' };
      }
      return existing;
    }

    const fallbackName =
      displayNameOverride?.trim() ||
      user.displayName?.trim() ||
      email.split('@')[0] ||
      'Utilizador';

    const profile: UserProfile = {
      uid,
      email,
      displayName: clampStr(fallbackName, 100),
      role: isAdminAccount ? 'admin' : 'client',
      status: isAdminAccount ? 'approved' : 'pending',
      notes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

/**
 * Carrega a configuração privada cTrader + estratégia + proteção diária isolada deste utilizador.
 * Se outro email entrar na app, recebe uma configuração limpa sem nenhum dado do Admin.
 */
export async function loadPrivateTradingConfig(
  uid: string,
): Promise<PersistedUserConfig | null> {
  const path = `users/${uid}/private/config`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'config'));
    if (!snap.exists()) return null;
    const d = snap.data();

    const mode: ConnectionMode =
      d.mode === 'demo' || d.mode === 'live' ? d.mode : 'simulator';

    return {
      mode,
      credentials: {
        ...DEFAULT_CREDENTIALS,
        clientId: String(d.ctraderClientId ?? ''),
        clientSecret: String(d.ctraderClientSecret ?? ''),
        accessToken: String(d.ctraderAccessToken ?? ''),
        refreshToken: String(d.ctraderRefreshToken ?? ''),
        preferredAccountId: String(d.preferredAccountId ?? ''),
        useServerRefreshProxy: Boolean(d.useServerRefreshProxy ?? true),
      },
      strategyConfig: {
        ...DEFAULT_STRATEGY_CONFIG,
        momentumMode: d.momentumMode === 'FISHER' ? 'FISHER' : 'RSI_MACD',
        minConfluenceScore: clampNum(d.minConfluenceScore, 40, 95, 65),
        maxSpreadToSlPct: clampNum(d.maxSpreadToSlPct, 5, 30, 15),
        maxStretchAtr: clampNum(d.maxStretchAtr, 0.8, 3.0, 1.5),
        minRiskReward: clampNum(d.minRiskReward, 1.2, 4.0, 1.8),
        enforceSessionFilter: Boolean(d.enforceSessionFilter ?? false),
        aiExplanationEnabled: Boolean(d.aiExplanationEnabled ?? true),
      },
      protectionConfig: {
        ...DEFAULT_PROTECTION_CONFIG,
        accountBalanceEur: clampNum(d.accountBalanceEur, 1, 10_000_000, 10),
        leverage: clampNum(d.leverage, 1, 2000, 500),
        riskPerTradePct: clampNum(d.riskPerTradePct, 0.5, 25, 5),
        dailyTargetEur: clampNum(d.dailyTargetEur, 0.1, 1_000_000, 1),
        dailyStopLossEur: clampNum(d.dailyStopLossEur, 0.1, 1_000_000, 1),
        maxDailySignals: clampNum(d.maxDailySignals, 1, 20, 3),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePrivateTradingConfig(
  uid: string,
  config: PersistedUserConfig,
): Promise<void> {
  const path = `users/${uid}/private/config`;
  try {
    const payload = {
      ownerId: uid,
      mode: config.mode,
      ctraderClientId: clampStr(config.credentials.clientId, 200),
      ctraderClientSecret: clampStr(config.credentials.clientSecret, 200),
      ctraderAccessToken: clampStr(config.credentials.accessToken, 1000),
      ctraderRefreshToken: clampStr(config.credentials.refreshToken, 1000),
      preferredAccountId: clampStr(config.credentials.preferredAccountId, 64),
      useServerRefreshProxy: Boolean(config.credentials.useServerRefreshProxy),
      momentumMode: config.strategyConfig.momentumMode,
      minConfluenceScore: clampNum(config.strategyConfig.minConfluenceScore, 40, 95, 65),
      maxSpreadToSlPct: clampNum(config.strategyConfig.maxSpreadToSlPct, 5, 30, 15),
      maxStretchAtr: clampNum(config.strategyConfig.maxStretchAtr, 0.8, 3.0, 1.5),
      minRiskReward: clampNum(config.strategyConfig.minRiskReward, 1.2, 4.0, 1.8),
      enforceSessionFilter: Boolean(config.strategyConfig.enforceSessionFilter),
      aiExplanationEnabled: Boolean(config.strategyConfig.aiExplanationEnabled),
      accountBalanceEur: clampNum(config.protectionConfig.accountBalanceEur, 1, 10_000_000, 10),
      leverage: clampNum(config.protectionConfig.leverage, 1, 2000, 500),
      riskPerTradePct: clampNum(config.protectionConfig.riskPerTradePct, 0.5, 25, 5),
      dailyTargetEur: clampNum(config.protectionConfig.dailyTargetEur, 0.1, 1_000_000, 1),
      dailyStopLossEur: clampNum(config.protectionConfig.dailyStopLossEur, 0.1, 1_000_000, 1),
      maxDailySignals: clampNum(config.protectionConfig.maxDailySignals, 1, 20, 3),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', uid, 'private', 'config'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Diário de operações isolado por utilizador no Firestore.
 */
export async function loadUserTrades(uid: string): Promise<ManualTradeLog[]> {
  const path = `users/${uid}/trades`;
  try {
    const q = query(
      collection(db, 'users', uid, 'trades'),
      where('ownerId', '==', uid),
      limit(80),
    );
    const snap = await getDocs(q);
    const items: ManualTradeLog[] = snap.docs.map((d) => {
      const data = d.data();
      const createdMs =
        typeof data.createdAt?.toMillis === 'function'
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        id: d.id,
        dateLisbon: String(data.dateLisbon || ''),
        timestamp: createdMs,
        symbol: String(data.symbol || 'EURUSD'),
        direction: data.direction === 'SELL' ? 'SELL' : 'BUY',
        lot: Number(data.lot || 0.01),
        entryPrice: Number(data.entryPrice || 1),
        exitPrice: data.exitPrice ? Number(data.exitPrice) : undefined,
        pnlEur: Number(data.pnlEur || 0),
        pips: Number(data.pips || 0),
        outcome:
          data.outcome === 'LOSS'
            ? 'LOSS'
            : data.outcome === 'BREAKEVEN'
              ? 'BREAKEVEN'
              : 'WIN',
        notes: String(data.notes || ''),
      };
    });
    return items.sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addUserTrade(
  uid: string,
  log: Omit<ManualTradeLog, 'id'>,
): Promise<ManualTradeLog> {
  const tradeId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/trades/${tradeId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      dateLisbon: clampStr(log.dateLisbon, 10),
      symbol: clampStr(log.symbol, 20),
      direction: log.direction === 'SELL' ? 'SELL' : 'BUY',
      lot: clampNum(log.lot, 0.01, 100, 0.01),
      entryPrice: Math.max(0.00001, Number(log.entryPrice) || 1),
      pnlEur: clampNum(log.pnlEur, -1_000_000, 1_000_000, 0),
      pips: clampNum(log.pips, -100_000, 100_000, 0),
      outcome: log.outcome,
      notes: clampStr(log.notes || '', 300),
      createdAt: serverTimestamp(),
    };
    if (log.exitPrice && log.exitPrice > 0) {
      payload.exitPrice = Number(log.exitPrice);
    }
    await setDoc(doc(db, 'users', uid, 'trades', tradeId), payload);
    return { ...log, id: tradeId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserTrade(uid: string, tradeId: string): Promise<void> {
  const path = `users/${uid}/trades/${tradeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'trades', tradeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== ADMIN MANAGEMENT FUNCTIONS ====================

export async function listAllUsersAdmin(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserApprovalAdmin(
  targetUid: string,
  updates: {
    status: UserApprovalStatus;
    role?: UserRole;
    notes?: string;
  },
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    const payload: Record<string, unknown> = {
      status: updates.status,
      updatedAt: serverTimestamp(),
    };
    if (updates.role) payload.role = updates.role;
    if (updates.notes !== undefined) payload.notes = clampStr(updates.notes, 300);

    await updateDoc(doc(db, 'users', targetUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserProfileAdmin(targetUid: string): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'users', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Permite ao Admin (após entrar com Google) associar uma senha à sua conta nuno.revez@gmail.com
 * para poder entrar com Email + Senha em qualquer dispositivo Android/APK.
 */
export async function linkPasswordToAccount(user: User, password: string): Promise<void> {
  if (!user.email) {
    throw new Error('A conta atual não tem um email associado.');
  }
  const cred = EmailAuthProvider.credential(user.email, password);
  await linkWithCredential(user, cred);
}
