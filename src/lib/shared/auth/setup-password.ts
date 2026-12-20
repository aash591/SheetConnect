export const SETUP_PASSWORD_HINT = 'At least 6 characters, with an uppercase letter, a lowercase letter, and a number.';

export function setupPasswordError(password: string): string | null {
  if (password.length < 6 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return SETUP_PASSWORD_HINT;
  }
  if (new TextEncoder().encode(password).length > 72) return 'Password must be at most 72 bytes.';
  return null;
}
