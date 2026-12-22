import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-semibold hover:bg-cyan-500/25 transition-colors whitespace-nowrap shrink-0'
            : 'w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 active:scale-[0.99] transition'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? 'Instalar' : 'Instalar App SignalsAI no Telemóvel'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-700 text-slate-200 text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0'
              : 'w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-100 font-medium text-sm hover:bg-slate-800 transition'
          }
        >
          <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{compact ? 'Instalar iOS' : 'Adicionar ao Ecrã Inicial (iOS)'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#121826] p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-100">Instalar no iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-300 list-decimal list-inside">
                <li>Toca no botão <strong>Partilhar</strong> na barra inferior do Safari.</li>
                <li>Desliza e seleciona <strong>Ecrã principal</strong>.</li>
                <li>Confirma em <strong>Adicionar</strong> para abrir a SignalsAI em ecrã inteiro.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-slate-800 text-slate-100 text-sm font-medium hover:bg-slate-700"
              >
                Compreendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 right-4 lg:right-auto z-50 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/95 px-3.5 py-2.5 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>Modo Offline — a apresentar dados locais em cache.</span>
    </div>
  );
};
