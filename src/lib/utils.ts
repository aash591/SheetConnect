import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
export { sanitizeColumnName, sanitizeTableName } from "./shared/identifier-utils"

/**
 * Merge Tailwind CSS classes with proper conflict resolution
 * Used by shadcn/ui components
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Normalize legacy local upload URLs so they always resolve through the
 * authenticated file API instead of a public /uploads path.
 */
export function getProtectedFileUrl(value: string): string {
  if (!value) return value
  if (value.startsWith('/api/file/')) return value
  if (value.startsWith('/uploads/')) return `/api/file${value}`
  if (value.startsWith('uploads/')) return `/api/file/${value}`
  return value
}

/**
 * Generates a secure 6-character verification code
 * Format: Mix of uppercase letters and numbers
 * Example: A1B2C3, X9Y8Z7
 */
export function generateVerificationCode(): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numbers = '0123456789';
  
  let code = '';
  
  // Ensure we have at least 3 letters and 3 numbers
  for (let i = 0; i < 3; i++) {
    code += letters[Math.floor(Math.random() * letters.length)];
    code += numbers[Math.floor(Math.random() * numbers.length)];
  }
  
  // Shuffle the code to randomize position
  return code.split('').sort(() => Math.random() - 0.5).join('');
}
