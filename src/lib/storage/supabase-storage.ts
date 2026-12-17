/**
 * Supabase Storage Provider
 * Stores files in Supabase Storage buckets
 * Maintains same folder structure as local storage (campaign-name/filename.ext)
 * 
 * Environment Variables:
 * - SUPABASE_STORAGE_BUCKET: Bucket name (default: 'wedding-cards')
 * 
 * Behavior:
 * - Always generates signed URLs (works for both public and private buckets)
 * - Signed URLs have 10-year expiration
 * - Falls back to public URLs if signed URL generation fails
 * 
 * Note: Trusted Supabase storage image URLs may be proxied through /api/proxy/image
 * when the browser cannot fetch the storage origin directly.
 */

import { getSupabaseAdmin } from '@/lib/shared/database/supabaseAdmin';
import { IStorageService, StorageUploadOptions, StorageUploadResult } from './storage-interface';

export class SupabaseStorageProvider implements IStorageService {
  private bucketName: string;

  constructor(bucketName?: string) {
    // Use provided bucket name, or env variable, or default
    this.bucketName = bucketName || process.env.SUPABASE_STORAGE_BUCKET || 'wedding-cards';
  }

  /**
   * Upload file to Supabase Storage
   */
  async upload(options: StorageUploadOptions): Promise<StorageUploadResult> {
    try {
      const supabaseAdmin = getSupabaseAdmin();

      const { data, error } = await supabaseAdmin.storage
        .from(this.bucketName)
        .upload(options.path, options.file, {
          contentType: this.getContentType(options.fileName),
          upsert: false
        });

      if (error) {
        console.error('Supabase storage upload error:', error);
        return {
          success: false,
          error: error.message
        };
      }

      // Always use signed URLs for Supabase Storage
      // This works for both public and private buckets and ensures consistent behavior
      const expiresIn = 60 * 60 * 24 * 365 * 10; // 10 years in seconds
      const { data: signedData, error: signedError } = await supabaseAdmin.storage
        .from(this.bucketName)
        .createSignedUrl(data.path, expiresIn);
      
      let finalUrl: string;
      
      if (signedError || !signedData?.signedUrl) {
        console.error('[Supabase Storage] Failed to create signed URL:', signedError);
        console.warn('[Supabase Storage] Falling back to public URL. Bucket might need to be public or check permissions.');
        // Fallback to public URL if signed URL fails
        const { data: urlData } = supabaseAdmin.storage
          .from(this.bucketName)
          .getPublicUrl(data.path);
        finalUrl = urlData.publicUrl;
      } else {
        finalUrl = signedData.signedUrl;
      }

      console.log('[Supabase Storage] Upload successful:', {
        bucket: this.bucketName,
        path: data.path,
        urlType: finalUrl.includes('/sign/') ? 'signed (with token)' : 'public (no token)',
        urlPreview: finalUrl.substring(0, 100) + '...'
      });

      return {
        success: true,
        url: finalUrl,
        path: data.path
      };

    } catch (error) {
      console.error('Error uploading to Supabase storage:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Get URL for a file (always uses signed URLs for consistency)
   */
  async getUrl(filePath: string): Promise<string> {
    const supabaseAdmin = getSupabaseAdmin();
    
    // Always try to create signed URL first (works for both public and private buckets)
    const expiresIn = 60 * 60 * 24 * 365 * 10; // 10 years
    const { data: signedData, error } = await supabaseAdmin.storage
      .from(this.bucketName)
      .createSignedUrl(filePath, expiresIn);
    
    if (!error && signedData?.signedUrl) {
      return signedData.signedUrl;
    }
    
    // Fallback to public URL if signed URL fails
    console.warn('[Supabase Storage] Failed to create signed URL, falling back to public URL:', error);
    const { data } = supabaseAdmin.storage
      .from(this.bucketName)
      .getPublicUrl(filePath);

    return data.publicUrl;
  }

  /**
   * Delete file from Supabase Storage
   */
  async delete(filePath: string): Promise<boolean> {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const { error } = await supabaseAdmin.storage
        .from(this.bucketName)
        .remove([filePath]);

      if (error) {
        console.error('Supabase storage delete error:', error);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error deleting from Supabase storage:', error);
      return false;
    }
  }

  /**
   * Check if file exists
   */
  async exists(filePath: string): Promise<boolean> {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const { data, error } = await supabaseAdmin.storage
        .from(this.bucketName)
        .list(filePath);

      return !error && data && data.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Helper to determine content type from filename
   */
  private getContentType(fileName: string): string {
    const ext = fileName.split('.').pop()?.toLowerCase();
    const mimeTypes: Record<string, string> = {
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'gif': 'image/gif',
      'webp': 'image/webp',
      'svg': 'image/svg+xml'
    };
    return mimeTypes[ext || ''] || 'application/octet-stream';
  }
}
