import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import {
  deleteUserProfileAdmin,
  linkPasswordToAccount,
  listAllUsersAdmin,
  updateUserApprovalAdmin,
} from '../services/userStore';
import type { UserApprovalStatus, UserProfile } from '../services/userStore';

interface AdminPanelViewProps {
  currentUser: User;
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({ currentUser }) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'ALL' | UserApprovalStatus>('ALL');
  const [search, setSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Admin password link (allows Google-verified nuno.revez@gmail.com to also log in with Email + Password in Android APK)
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdFeedback, setPwdFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const hasPasswordProvider = currentUser.providerData.some(
    (p) => p.providerId === 'password',
  );

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listAllUsersAdmin();
      setUsers(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar utilizadores.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let suspended = 0;
    for (const u of users) {
      if (u.status === 'pending') pending += 1;
      else if (u.status === 'approved') approved += 1;
      else if (u.status === 'suspended') suspended += 1;
    }
    return { total: users.length, pending, approved, suspended };
  }, [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => {
        if (filter !== 'ALL' && u.status !== filter) return false;
        if (!q) return true;
        return (
          u.email.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rank = (s: UserApprovalStatus) => (s === 'pending' ? 0 : s === 'approved' ? 1 : 2);
        return rank(a.status) - rank(b.status);
      });
  }, [users, filter, search]);

  const handleSetStatus = async (target: UserProfile, status: UserApprovalStatus) => {
    setBusyUid(target.uid);
    setError(null);
    try {
      await updateUserApprovalAdmin(target.uid, { status });
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, status } : u)),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar estado.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (target: UserProfile) => {
    if (target.uid === currentUser.uid) return;
    setBusyUid(target.uid);
    setError(null);
    try {
      await deleteUserProfileAdmin(target.uid);
      setUsers((prev) => prev.filter((u) => u.uid !== target.uid));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao eliminar perfil.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleLinkPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setPwdFeedback({ ok: false, text: 'A senha precisa de ter pelo menos 6 caracteres.' });
      return;
    }
    setPwdBusy(true);
    setPwdFeedback(null);
    try {
      await linkPasswordToAccount(currentUser, newPassword);
      setNewPassword('');
      setPwdFeedback({
        ok: true,
        text: `Senha associada a ${currentUser.email}! Agora podes entrar com Email + Senha no APK Android e a tua configuração cTrader privada carrega automaticamente.`,
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg =
        code === 'auth/operation-not-allowed'
          ? 'Ativa primeiro "Email/Password" em Firebase Console → Authentication → Sign-in method.'
          : code === 'auth/provider-already-linked'
            ? 'Esta conta já tem uma senha associada.'
            : err instanceof Error
              ? err.message
              : 'Erro ao associar senha.';
      setPwdFeedback({ ok: false, text: msg });
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + KPI Strip */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              <h1 className="text-base sm:text-lg font-bold text-slate-100">
                Painel de Administração · Controlo de Clientes
              </h1>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Aprova ou suspende registos de clientes. Cada cliente tem o seu próprio espaço isolado — nunca vê as tuas credenciais cTrader.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-100 hover:border-cyan-500/50 hover:text-cyan-300 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar Lista</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80 font-mono tabular-nums">
          <div>
            <div className="font-sans text-xs text-slate-400">Total Registos</div>
            <div className="mt-1 text-xl font-bold text-slate-100">{counts.total}</div>
          </div>
          <div>
            <div className="font-sans text-xs text-slate-400">Pendentes</div>
            <div className="mt-1 text-xl font-bold text-amber-400">{counts.pending}</div>
          </div>
          <div>
            <div className="font-sans text-xs text-slate-400">Aprovados</div>
            <div className="mt-1 text-xl font-bold text-emerald-400">{counts.approved}</div>
          </div>
          <div>
            <div className="font-sans text-xs text-slate-400">Suspensos</div>
            <div className="mt-1 text-xl font-bold text-rose-400">{counts.suspended}</div>
          </div>
        </div>
      </section>

      {/* Admin Password Linking Card */}
      <section className="rounded-2xl border border-cyan-500/30 bg-[#121826] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-bold text-slate-100">
            Acesso por Email e Senha do Administrador ({currentUser.email})
          </h2>
        </div>

        {hasPasswordProvider ? (
          <div className="flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              A tua conta de Administrador já tem senha configurada. Podes entrar com <strong>{currentUser.email}</strong> e a tua senha em qualquer dispositivo, com a configuração cTrader sincronizada automaticamente.
            </span>
          </div>
        ) : (
          <form onSubmit={handleLinkPassword} className="space-y-2.5">
            <p className="text-xs text-slate-300 leading-relaxed">
              Define uma senha para a tua conta <strong>{currentUser.email}</strong> para poderes iniciar sessão com Email e Senha em qualquer dispositivo móvel ou computador, mantendo o acesso de Administrador e a tua configuração sincronizada.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Escolhe uma senha Admin (mín. 6 caracteres)"
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={pwdBusy}
                className="min-h-[44px] px-5 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
              >
                {pwdBusy ? 'A guardar...' : 'Associar Senha Admin'}
              </button>
            </div>
            {pwdFeedback && (
              <p className={`text-xs ${pwdFeedback.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                {pwdFeedback.text}
              </p>
            )}
          </form>
        )}
      </section>

      {/* Users Management List */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#121826] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar cliente por email ou nome..."
              className="w-full min-h-[44px] rounded-xl border border-slate-800 bg-[#0B0F17] pl-10 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-[#0B0F17] p-1 border border-slate-800 overflow-x-auto">
            {(
              [
                { id: 'ALL', label: `Todos (${counts.total})` },
                { id: 'pending', label: `Pendentes (${counts.pending})` },
                { id: 'approved', label: `Aprovados (${counts.approved})` },
                { id: 'suspended', label: `Suspensos (${counts.suspended})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-950/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-400">
            A carregar utilizadores registados...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Users className="w-7 h-7 text-slate-600 mx-auto" />
            <p className="text-xs text-slate-400">
              Nenhum utilizador encontrado neste filtro.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
            {filtered.map((u) => {
              const isSelf = u.uid === currentUser.uid;
              const isBusy = busyUid === u.uid;
              return (
                <div
                  key={u.uid}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-100 truncate">
                        {u.displayName}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          u.role === 'admin' ? 'text-cyan-300' : 'text-slate-400'
                        }`}
                      >
                        {u.role === 'admin' ? 'Admin' : 'Cliente'}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          u.status === 'approved'
                            ? 'text-emerald-400'
                            : u.status === 'pending'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {u.status === 'approved'
                          ? 'Aprovado'
                          : u.status === 'pending'
                            ? 'Pendente'
                            : 'Suspenso'}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-slate-400 truncate mt-0.5">
                      {u.email}
                    </div>
                  </div>

                  {!isSelf && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {u.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetStatus(u, 'approved')}
                          className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Aprovar</span>
                        </button>
                      )}

                      {u.status !== 'suspended' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetStatus(u, 'suspended')}
                          className="min-h-[40px] px-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-semibold hover:bg-amber-500/20 disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Suspender</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(u)}
                        aria-label={`Eliminar ${u.email}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-800 text-slate-500 hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
