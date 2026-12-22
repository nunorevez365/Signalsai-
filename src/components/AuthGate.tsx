import React, { useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { Clock, Lock, LogIn, LogOut, ShieldAlert, UserPlus } from 'lucide-react';
import { ADMIN_EMAIL, FIREBASE_PROJECT_ID, auth } from '../firebase';
import type { UserProfile } from '../services/userStore';

const LOGO_PATH = '/assets/aistudio/1797931529290_307dc32c.jpg';

interface AuthScreenProps {
  onAuthError?: (msg: string) => void;
  onRegisteredName?: (name: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onRegisteredName }) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsEmailProviderHint, setNeedsEmailProviderHint] = useState(false);

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      setNeedsEmailProviderHint(true);
      return 'O método Email/Senha ainda precisa de ser ativado na Consola Firebase (leva 10 segundos). Entretanto, podes entrar já com o botão Google abaixo.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Email ou senha incorretos. Verifica os dados ou cria uma nova conta.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'Este email já está registado. Muda para o separador "Entrar".';
    }
    if (code === 'auth/weak-password') {
      return 'A senha deve ter pelo menos 6 caracteres.';
    }
    if (code === 'auth/invalid-email') {
      return 'Indica um endereço de email válido.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'A janela de login Google foi fechada antes de concluir.';
    }
    if (code === 'auth/popup-blocked' || code === 'auth/unauthorized-domain') {
      return 'No APK Android (WebView), entra diretamente com o teu Email e Senha acima.';
    }
    return err instanceof Error ? err.message : 'Falha na autenticação.';
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNeedsEmailProviderHint(false);

    if (!email.trim() || !password) {
      setError('Preenche o email e a senha.');
      return;
    }

    setBusy(true);
    try {
      if (tab === 'register') {
        if (displayName.trim()) {
          onRegisteredName?.(displayName.trim());
        }
        await createUserWithEmailAndPassword(auth, email.trim(), password);
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err: unknown) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setNeedsEmailProviderHint(false);
    setBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err: unknown) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0F17] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#121826] p-6 sm:p-7 space-y-6 shadow-2xl">
        {/* Brand */}
        <div className="text-center space-y-2">
          <img
            src={LOGO_PATH}
            alt="Logótipo SignalsAI"
            referrerPolicy="no-referrer"
            className="w-20 h-20 mx-auto rounded-2xl object-cover border border-slate-800"
          />
          <h1 className="text-2xl font-bold tracking-tight">
            <span className="text-white">Signals</span>
            <span className="text-emerald-400">AI</span>
          </h1>
          <p className="text-xs text-slate-400">
            Terminal Quantitativo cTrader · Acesso Pessoal e Clientes Aprovados
          </p>
        </div>

        {/* Segmented Login / Register */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0B0F17] p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
              tab === 'login'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`min-h-[42px] rounded-lg text-xs font-semibold transition-colors ${
              tab === 'register'
                ? 'bg-cyan-500/20 text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Registar Cliente
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {tab === 'register' && (
            <label className="block">
              <span className="text-xs text-slate-400">Nome</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ex.: João Silva"
                maxLength={100}
                className="mt-1 w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs text-slate-400">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@email.com"
              className="mt-1 w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-xs text-slate-400">Senha (mín. 6 caracteres)</span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#0B0F17] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3 text-xs text-rose-200 leading-relaxed space-y-1.5">
              <p>{error}</p>
              {needsEmailProviderHint && (
                <p className="text-amber-300">
                  Admin: abre{' '}
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-semibold"
                  >
                    Firebase Console → Authentication → Sign-in method
                  </a>{' '}
                  e ativa <strong>Email/Password</strong>.
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-xl bg-cyan-500 text-slate-950 font-bold text-sm hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors"
          >
            {tab === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            <span>
              {busy
                ? 'A processar...'
                : tab === 'login'
                  ? 'Entrar com Email e Senha'
                  : 'Criar Conta (Aguarda Aprovação)'}
            </span>
          </button>
        </form>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-slate-800 w-full" />
          <span className="bg-[#121826] px-3 text-[11px] text-slate-500 whitespace-nowrap">
            ou acesso rápido
          </span>
          <div className="border-t border-slate-800 w-full" />
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGoogleSignIn()}
          className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-slate-900 text-slate-100 text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Lock className="w-4 h-4 text-emerald-400" />
          <span>Entrar com Google ({ADMIN_EMAIL.split('@')[0]} / clientes)</span>
        </button>

        <p className="text-[11px] text-center text-slate-500 leading-relaxed">
          Registo simples sem link de confirmação por email. Novos clientes ficam pendentes até aprovação manual do Administrador.
        </p>
      </div>
    </div>
  );
};

interface PendingAccessScreenProps {
  profile: UserProfile;
}

export const PendingAccessScreen: React.FC<PendingAccessScreenProps> = ({ profile }) => {
  const isSuspended = profile.status === 'suspended';

  return (
    <div className="min-h-dvh bg-[#0B0F17] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#121826] p-6 sm:p-7 text-center space-y-5 shadow-2xl">
        <img
          src={LOGO_PATH}
          alt="SignalsAI"
          referrerPolicy="no-referrer"
          className="w-16 h-16 mx-auto rounded-2xl object-cover border border-slate-800"
        />

        {isSuspended ? (
          <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
        ) : (
          <Clock className="w-10 h-10 text-amber-400 mx-auto" />
        )}

        <div className="space-y-2">
          <h1 className="text-lg font-bold text-slate-100">
            {isSuspended ? 'Acesso Suspenso pelo Administrador' : 'Registo em Aprovação'}
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {isSuspended
              ? `A conta ${profile.email} encontra-se suspensa. Contacta o administrador (${ADMIN_EMAIL}) para reativação.`
              : `A tua conta (${profile.email}) foi criada com sucesso e aguarda aprovação do administrador (${ADMIN_EMAIL}). Assim que for aprovada, o acesso desbloqueia automaticamente neste ecrã.`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0B0F17] p-3 text-xs font-mono text-slate-400 space-y-1">
          <div>Utilizador: {profile.displayName}</div>
          <div>
            Estado:{' '}
            <strong className={isSuspended ? 'text-rose-400' : 'text-amber-300'}>
              {isSuspended ? 'SUSPENSO' : 'PENDENTE DE APROVAÇÃO'}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void signOut(auth)}
          className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-slate-900 text-slate-200 text-sm font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Terminar Sessão / Trocar Conta</span>
        </button>
      </div>
    </div>
  );
};
