/**
 * Règle unique de mot de passe pour la création et le changement de mot de passe
 * (inscription, activation d'un compte invité, réinitialisation).
 *
 * Elle ne s'applique PAS à la connexion : les comptes créés avec l'ancienne règle
 * (6 caractères) doivent pouvoir continuer à se connecter.
 * Le projet Supabase peut imposer une règle plus stricte : son message est alors affiché.
 */
export const PASSWORD_MIN_LENGTH = 8;

export const PASSWORD_HINT = `${PASSWORD_MIN_LENGTH} caractères minimum`;

/** Message d'erreur pour le mot de passe, ou null s'il respecte la règle. */
export function passwordError(password: string): string | null {
  if (!password) return 'Saisissez un mot de passe.';
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  return null;
}

/** Message d'erreur pour la confirmation, ou null si elle correspond. */
export function passwordConfirmError(password: string, confirmation: string): string | null {
  if (!confirmation) return 'Saisissez à nouveau le mot de passe.';
  if (password !== confirmation) return 'Les deux mots de passe ne correspondent pas.';
  return null;
}
