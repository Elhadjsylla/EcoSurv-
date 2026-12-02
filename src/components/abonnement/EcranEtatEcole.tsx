import React from 'react';
import { LogOut } from 'lucide-react';
import { Logo } from '../ui/Logo';
import { Button } from '../ui/Button';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import { useNavigationStore } from '../../store/useNavigationStore';

interface EcranEtatEcoleProps {
  titre: string;
  children: React.ReactNode;
  nomEcole?: string | null;
}

/** Déconnexion complète, comme depuis le menu du profil. */
export async function seDeconnecter(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch (err) {
    console.warn('[EcoSurv] Erreur déconnexion:', err);
  }
  useAuthStore.getState().logout();
  useNavigationStore.getState().reset();
  useNavigationStore.getState().setViewMode('landing');
}

/**
 * Écran plein, sans navigation, pour une école dont l'accès est suspendu ou expiré (rôles autres que le directeur).
 * Seule action : se déconnecter.
 */
export const EcranEtatEcole: React.FC<EcranEtatEcoleProps> = ({ titre, children, nomEcole }) => (
  <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 px-4 py-6 font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased">
    <div className="max-w-md w-full mx-auto flex items-center justify-between">
      <Logo height={28} />
      <Button variant="ghost" size="sm" onClick={() => void seDeconnecter()}>
        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
        Se déconnecter
      </Button>
    </div>

    <main className="max-w-md w-full mx-auto my-auto py-10">
      <div role="status" className="rounded-md border border-subtle bg-surface p-6 sm:p-8 space-y-4">
        {nomEcole && <p className="text-xs font-semibold text-muted truncate">{nomEcole}</p>}
        <h1 className="text-xl font-extrabold tracking-tight text-main">{titre}</h1>
        <div className="text-sm text-secondary leading-relaxed space-y-3">{children}</div>
      </div>
    </main>
  </div>
);
