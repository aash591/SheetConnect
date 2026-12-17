/**
 * Storage Service - Main Entry Point
 * Use environment variable to switch between storage providers
 * 
 * Folder structure is maintained in both local and Supabase:
 * - Local: uploads/campaign-name/filename.ext (served via /api/file)
 * - Supabase: bucket/campaign-name/filename.ext
 */

import { IStorageService } from './storage-interface';
import { LocalFilesystemStorage } from './local-filesystem-storage';
import { SupabaseStorageProvider } from './supabase-storage';

/**
 * Get the configured storage service
 * Switch providers via STORAGE_PROVIDER env variable
 * Bucket name configured via SUPABASE_STORAGE_BUCKET (defaults to 'wedding-cards')
 */
export function getStorageService(): IStorageService {
  const provider = process.env.STORAGE_PROVIDER || 'local';

  switch (provider) {
    case 'supabase':
      // Bucket name will be read from env or default in SupabaseStorageProvider
      return new SupabaseStorageProvider();
    case 'local':
    default:
      return new LocalFilesystemStorage();
  }
}

// Export types
export type { IStorageService, StorageUploadOptions, StorageUploadResult } from './storage-interface';

