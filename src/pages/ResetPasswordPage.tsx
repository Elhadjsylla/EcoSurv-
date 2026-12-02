import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { INITIAL_URL_HASH, supabase } from '../lib/supabase';
import { useNavigationStore } from '../store/useNavigationStore';
import { Logo } from '../components/ui/Logo';
import { LegalLinks } from '../components/legal/LegalLinks';
import { PASSWORD_HINT, passwordConfirmError, passwordError } from '../lib/passwordRules';

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]';

/** Lien de récupération lu dans cet onglet : permet de recharger la page sans perdre le formulaire. */
const RECOVERY_FLAG = 'ecosurv_recovery_link';

type Etat = 'verification' | 'pret' | 'invalide' | 'succes';

const readFlag = (): boolean => {
  try {
    return window.sessionStorage.getItem(RECOVERY_FLAG) === '1';
  } catch {
    return false;
  }
};
const writeFlag = (on: boolean) => {
  try {
    if (on) window.sessionStorage.setItem(RECOVERY_FLAG, '1');
    else window.sessionStorage.removeItem(RECOVERY_FLAG);
  } catch {
    // stockage indisponible : seul un rechargement de la page sera concerné
  }
};

/** Efface les jetons et les messages d'erreur de l'adresse affichée. */
const cleanUrl = () => {
  if (window.location.hash || window.location.search || window.location.href.endsWith('#')) {
    window.history.replaceState(null, '', '/reset-password');
  }
};

const inputClass = (invalid: boolean) =>
  `w-full h-12 pl-10 pr-12 rounded-xl border bg-white dark:bg-slate-950 text-base sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/30 focus:border-[#1D4ED8] transition-colors disabled:opacity-60 ${
    invalid ? 'border-rose-400 dark:border-rose-700' : 'border-slate-300 dark:border-slate-700'
  }`;

export const ResetPasswordPage: React.FC = () => {
  const [etat, setEtat] = useState<Etat>('verification');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [touched, setTouched] = useState({ password: false, confirm: false });
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const signingOut = useRef(false);

  // 1. Reconnaître le lien : erreur renvoyée par Supabase (lien expiré ou déjà utilisé),
  //    ou session de récupération créée par le lien.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(INITIAL_URL_HASH.replace(/^#/, ''));
    const linkError = params.get('error') || params.get('error_code') || params.get('error_description');
    const linkIsRecovery = params.get('type') === 'recovery' && Boolean(params.get('access_token'));

    if (linkError) {
      writeFlag(false);
      cleanUrl();
      setEtat('invalide');
      return;
    }

    // L'événement peut arriver après l'affichage de la page.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === 'PASSWORD_RECOVERY' && session) {
        writeFlag(true);
        cleanUrl();
        setEtat('pret');
      }
    });

    // getSession attend la fin de la lecture du lien par Supabase.
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return;
      cleanUrl();
      if (session && (linkIsRecovery || readFlag())) {
        writeFlag(true);
        setEtat('pret');
      } else {
        writeFlag(false);
        setEtat((current) => (current === 'pret' ? current : 'invalide'));
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const pwdError = passwordError(password);
  const cfmError = passwordConfirmError(password, confirm);
  const showPwdError = (touched.password || attempted) && pwdError;
  const showCfmError = (touched.confirm || attempted) && cfmError;

  const askNewLink = () => {
    writeFlag(false);
    useNavigationStore.getState().navigateToForgotPassword();
  };

  /** Déconnexion de tous les appareils, puis retour à la connexion (géré par App sur SIGNED_OUT). */
  const signOutEverywhere = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    writeFlag(false);
    const { error } = await supabase.auth.signOut({ scope: 'global' });
    if (error) {
      // La déconnexion globale n'a pas abouti (réseau) : on termine au moins la session de cet appareil.
      console.warn('[ResetPassword] Déconnexion globale impossible :', error.message);
      await supabase.auth.signOut({ scope: 'local' });
    }
    useNavigationStore.getState().navigateToLogin();
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAttempted(true);
    setServerError(null);
    if (pwdError || cfmError) return;

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        const code = (error as { code?: string }).code;
        const msg = (error.message || '').toLowerCase();
        if (code === 'same_password') {
          setServerError('Ce mot de passe est celui que vous utilisez déjà. Choisissez-en un autre.');
        } else if (code === 'weak_password') {
          setServerError(`Ce mot de passe est refusé car trop faible. ${error.message}`);
        } else if (code === 'session_not_found' || code === 'session_expired' || msg.includes('session missing') || msg.includes('session')) {
          writeFlag(false);
          setEtat('invalide');
        } else if (error.name === 'AuthRetryableFetchError' || msg.includes('fetch') || msg.includes('network')) {
          setServerError('Impossible de joindre le serveur. Vérifiez votre connexion internet, puis réessayez.');
        } else {
          setServerError("Le mot de passe n'a pas pu être modifié. Réessayez dans un instant.");
        }
        setSubmitting(false);
        return;
      }
      setEtat('succes');
      setSubmitting(false);
      // Laisser le temps de lire le message, puis déconnecter partout.
      window.setTimeout(() => void signOutEverywhere(), 2500);
    } catch (err) {
      console.warn('[ResetPassword] Erreur inattendue :', err);
      setServerError('Impossible de joindre le serveur. Vérifiez votre connexion internet, puis réessayez.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-950 font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased">
      <div className="mx-auto flex w-full max-w-md items-center justify-center px-4 pt-6">
        <Logo height={26} />
      </div>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xs space-y-5">
          {etat === 'verification' && (
            <div className="flex flex-col items-center gap-3 py-6 text-center" role="status" aria-live="polite">
              <span className="h-6 w-6 rounded-full border-2 border-[#1D4ED8]/30 border-t-[#1D4ED8] animate-spin" aria-hidden="true" />
              <p className="text-sm text-slate-600 dark:text-slate-400">Vérification du lien…</p>
            </div>
          )}

          {etat === 'invalide' && (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">Ce lien n'est plus valide</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Il a peut-être expiré ou déjà servi. Demandez un nouveau lien : il arrivera par email.
              </p>
              <button
                type="button"
                onClick={askNewLink}
                className={`w-full h-12 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-sm transition-colors cursor-pointer ${FOCUS_RING}`}
              >
                Demander un nouveau lien
              </button>
              <a
                href="/login"
                onClick={(e) => {
                  e.preventDefault();
                  useNavigationStore.getState().navigateToLogin();
                }}
                className={`inline-flex min-h-[44px] items-center text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline rounded ${FOCUS_RING}`}
              >
                Retour à la connexion
              </a>
            </div>
          )}

          {etat === 'succes' && (
            <div className="space-y-4 text-center" role="status" aria-live="polite">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">Mot de passe modifié</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Vous allez être redirigé vers la connexion. Connectez-vous avec votre nouveau mot de passe.
              </p>
              <button
                type="button"
                onClick={() => void signOutEverywhere()}
                className={`w-full h-12 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-sm transition-colors cursor-pointer ${FOCUS_RING}`}
              >
                Aller à la connexion
              </button>
            </div>
          )}

          {etat === 'pret' && (
            <>
              <div className="space-y-2">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400">
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                </div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  Choisir un nouveau mot de passe
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Choisissez un mot de passe d'au moins 8 caractères, puis saisissez-le une seconde fois.
                </p>
              </div>

              {serverError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-sm text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{serverError}</span>
                </div>
              )}

              <form onSubmit={onSubmit} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="reset-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Nouveau mot de passe
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      id="reset-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      autoFocus
                      value={password}
                      disabled={submitting}
                      aria-invalid={Boolean(showPwdError)}
                      aria-describedby="reset-password-help"
                      onChange={(e) => setPassword(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                      className={inputClass(Boolean(showPwdError))}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      className={`absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p
                    id="reset-password-help"
                    className={`flex items-start gap-1.5 text-xs ${showPwdError ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}
                  >
                    {showPwdError && <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    <span>{showPwdError || PASSWORD_HINT}</span>
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reset-password-confirm" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Confirmer le mot de passe
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      id="reset-password-confirm"
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirm}
                      disabled={submitting}
                      aria-invalid={Boolean(showCfmError)}
                      aria-describedby={showCfmError ? 'reset-password-confirm-error' : undefined}
                      onChange={(e) => setConfirm(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, confirm: true }))}
                      className={inputClass(Boolean(showCfmError))}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      className={`absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {showCfmError && (
                    <p id="reset-password-confirm-error" className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{showCfmError}</span>
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full h-12 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING}`}
                >
                  {submitting ? (
                    <>
                      <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" aria-hidden="true" />
                      <span>Enregistrement…</span>
                    </>
                  ) : (
                    <span>Enregistrer le mot de passe</span>
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </main>

      <div className="px-4 pb-6 text-center text-[11px] text-slate-500 dark:text-slate-400 space-y-2">
        <LegalLinks className="!text-[11px]" />
        <div>&copy; {new Date().getFullYear()} EcoSurv</div>
      </div>
    </div>
  );
};

export default ResetPasswordPage;
