import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail, RotateCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useNavigationStore } from '../store/useNavigationStore';
import { Logo } from '../components/ui/Logo';
import { LegalLinks } from '../components/legal/LegalLinks';

const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]';

const RESEND_DELAY_SECONDS = 60;
/** Fin du délai avant un nouvel envoi, gardée pour l'onglet (un rechargement ne la remet pas à zéro). */
const COOLDOWN_KEY = 'ecosurv_reset_link_until';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MESSAGE_ENVOYE =
  'Si cette adresse correspond à un compte, vous allez recevoir un email avec un lien. Pensez à vérifier vos courriers indésirables.';
const MESSAGE_RESEAU = 'Impossible de joindre le serveur. Vérifiez votre connexion internet, puis réessayez.';
const MESSAGE_LIMITE = 'Trop de demandes, réessayez dans quelques minutes.';

type Etat = 'saisie' | 'envoi' | 'envoye' | 'reseau' | 'limite';

const readCooldownEnd = (): number => {
  try {
    return Number(window.sessionStorage.getItem(COOLDOWN_KEY)) || 0;
  } catch {
    return 0;
  }
};

const startCooldown = () => {
  try {
    window.sessionStorage.setItem(COOLDOWN_KEY, String(Date.now() + RESEND_DELAY_SECONDS * 1000));
  } catch {
    // stockage indisponible : le délai reste géré en mémoire par l'état de la page
  }
};

/** Erreur réseau : le serveur n'a pas pu être joint (aucune réponse HTTP). */
const isNetworkError = (err: unknown): boolean => {
  const e = err as { name?: string; status?: number; message?: string } | null;
  if (!e) return false;
  if (e.name === 'AuthRetryableFetchError') return true;
  if (e.status === 0) return true;
  const msg = (e.message || '').toLowerCase();
  return msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed');
};

/** Limite d'envoi d'emails de Supabase. */
const isRateLimitError = (err: unknown): boolean => {
  const e = err as { code?: string; status?: number } | null;
  return Boolean(e && (e.code === 'over_email_send_rate_limit' || e.status === 429));
};

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [etat, setEtat] = useState<Etat>('saisie');
  const [now, setNow] = useState(() => Date.now());
  const [cooldownEnd, setCooldownEnd] = useState<number>(() => readCooldownEnd());

  const remaining = Math.max(0, Math.ceil((cooldownEnd - now) / 1000));

  // Décompte visible, une fois par seconde tant que le délai court.
  useEffect(() => {
    if (remaining <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [remaining]);

  const validateEmail = (value: string): string | null => {
    if (!value.trim()) return 'Saisissez votre adresse email.';
    if (!EMAIL_PATTERN.test(value.trim())) return 'Cette adresse email ne semble pas complète (exemple : nom@domaine.com).';
    return null;
  };

  const goToLogin = () => useNavigationStore.getState().navigateToLogin();

  const send = async () => {
    const err = validateEmail(email);
    setEmailError(err);
    if (err || etat === 'envoi' || remaining > 0) return;

    setEtat('envoi');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        if (isNetworkError(error)) {
          setEtat('reseau');
          return;
        }
        if (isRateLimitError(error)) {
          startCooldown();
          setCooldownEnd(readCooldownEnd() || Date.now() + RESEND_DELAY_SECONDS * 1000);
          setNow(Date.now());
          setEtat('limite');
          return;
        }
        // Toute autre réponse : message neutre, pour ne jamais révéler si un compte existe.
        console.warn('[ForgotPassword] Réponse Supabase :', error.status, error.code);
      }
      startCooldown();
      setCooldownEnd(readCooldownEnd() || Date.now() + RESEND_DELAY_SECONDS * 1000);
      setNow(Date.now());
      setEtat('envoye');
    } catch (err2) {
      if (isNetworkError(err2)) {
        setEtat('reseau');
        return;
      }
      console.warn('[ForgotPassword] Erreur inattendue :', err2);
      startCooldown();
      setCooldownEnd(readCooldownEnd() || Date.now() + RESEND_DELAY_SECONDS * 1000);
      setNow(Date.now());
      setEtat('envoye');
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void send();
  };

  const sending = etat === 'envoi';
  const sent = etat === 'envoye' || etat === 'limite';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-950 font-['Plus_Jakarta_Sans',sans-serif] text-slate-900 dark:text-slate-100 antialiased">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3 px-4 pt-6">
        <a
          href="/login"
          onClick={(e) => {
            e.preventDefault();
            goToLogin();
          }}
          className={`inline-flex min-h-[44px] items-center gap-2 px-3.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 transition-colors ${FOCUS_RING}`}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Retour à la connexion</span>
        </a>
        <Logo height={26} />
      </div>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xs space-y-5">
          <div className="space-y-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Mot de passe oublié
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Saisissez l'adresse email de votre compte. Nous vous enverrons un lien pour choisir un nouveau mot de passe.
            </p>
          </div>

          {sent && (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                etat === 'limite'
                  ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {etat === 'limite' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{etat === 'limite' ? MESSAGE_LIMITE : MESSAGE_ENVOYE}</span>
            </div>
          )}

          {etat === 'reseau' && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-sm text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{MESSAGE_RESEAU}</span>
            </div>
          )}

          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="forgot-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Adresse email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  id="forgot-email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  autoFocus
                  value={email}
                  disabled={sending}
                  aria-invalid={Boolean(emailError)}
                  aria-describedby={emailError ? 'forgot-email-error' : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError(null);
                  }}
                  onBlur={() => {
                    if (email) setEmailError(validateEmail(email));
                  }}
                  placeholder="exemple@exemple.com"
                  className={`w-full h-12 pl-10 pr-3.5 rounded-xl border bg-white dark:bg-slate-950 text-base sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/30 focus:border-[#1D4ED8] transition-colors disabled:opacity-60 ${
                    emailError ? 'border-rose-400 dark:border-rose-700' : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
              </div>
              {emailError && (
                <p id="forgot-email-error" className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{emailError}</span>
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={sending || remaining > 0}
              className={`w-full h-12 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING}`}
            >
              {sending ? (
                <>
                  <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" aria-hidden="true" />
                  <span>Envoi en cours…</span>
                </>
              ) : etat === 'reseau' ? (
                <>
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                  <span>Réessayer</span>
                </>
              ) : remaining > 0 ? (
                <span>Renvoyer le lien dans {remaining} s</span>
              ) : sent ? (
                <span>Renvoyer le lien</span>
              ) : (
                <span>Envoyer le lien</span>
              )}
            </button>
            {remaining > 0 && (
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                Vous pourrez demander un nouveau lien dans {remaining} seconde{remaining > 1 ? 's' : ''}.
              </p>
            )}
          </form>
        </div>
      </main>

      <div className="px-4 pb-6 text-center text-[11px] text-slate-500 dark:text-slate-400 space-y-2">
        <LegalLinks className="!text-[11px]" />
        <div>&copy; {new Date().getFullYear()} EcoSurv</div>
      </div>
    </div>
  );
};

export default ForgotPasswordPage;
