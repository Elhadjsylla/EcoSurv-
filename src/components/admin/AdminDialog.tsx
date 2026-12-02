import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { FOCUS_RING } from './adminUi';

interface AdminDialogProps {
  titre: string;
  onClose: () => void;
  /** Pendant une action en cours : Échap, clic sur le fond et bouton de fermeture sont neutralisés. */
  occupe?: boolean;
  children: React.ReactNode;
}

/**
 * Fenêtre modale de la console : fond bloquant, fermeture par Échap ou par le bouton, focus placé dans la fenêtre à
 * l'ouverture et rendu à l'élément d'origine à la fermeture, défilement d'arrière-plan bloqué.
 */
export const AdminDialog: React.FC<AdminDialogProps> = ({ titre, onClose, occupe = false, children }) => {
  const panneau = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const precedent = document.activeElement as HTMLElement | null;
    const defilementAvant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panneau.current?.focus();
    return () => {
      document.body.style.overflow = defilementAvant;
      precedent?.focus?.();
    };
  }, []);

  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !occupe) onClose();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [onClose, occupe]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !occupe) onClose();
      }}
    >
      <div
        ref={panneau}
        role="dialog"
        aria-modal="true"
        aria-label={titre}
        tabIndex={-1}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 outline-none sm:max-w-lg sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">{titre}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={occupe}
            aria-label="Fermer"
            className={`rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white ${FOCUS_RING}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
