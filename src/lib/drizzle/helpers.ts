/**
 * Drizzle Helper Utilities
 * Simple helpers for common database operations
 * 
 * These helpers replace database triggers for auto-updating timestamps.
 * This approach gives you full control and avoids SQL migration files.
 * 
 * IMPORTANT: Use this for all Drizzle update operations!
 * 
 * Note: Files still using Supabase client should continue manually
 * setting `updated_at: new Date().toISOString()` until migrated to Drizzle.
 */

/**
 * Automatically adds updatedAt timestamp to update data
 * 
 * Use this helper to ensure updated_at is always set on updates.
 * This replaces database triggers for a pure Drizzle approach.
 * 
 * Performance: Creating Date() object is ~0.001ms (negligible)
 * 
 * @example
 * ```typescript
 * // ✅ CORRECT - Use withUpdatedAt helper
 * const updateData = withUpdatedAt({
 *   name: 'New Name',
 *   isActive: true
 * });
 * await db.update(users).set(updateData).where(eq(users.id, userId));
 * 
 * // ❌ WRONG - Don't manually set updatedAt when using Drizzle
 * await db.update(users).set({
 *   name: 'New Name',
 *   updatedAt: new Date()  // Don't do this - use withUpdatedAt instead!
 * }).where(eq(users.id, userId));
 * ```
 * 
 * @param data - The update data object (without updatedAt)
 * @returns The same data object with updatedAt: Date added
 */
export function withUpdatedAt<T extends Record<string, unknown>>(
  data: T
): T & { updatedAt: Date } {
  return {
    ...data,
    updatedAt: new Date(),
  };
}
