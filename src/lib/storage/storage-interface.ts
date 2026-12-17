/**
 * Storage Interface
 * Abstraction layer for file storage - allows switching between different providers
 */

export interface StorageUploadOptions {
  file: Buffer;
  path: string; // e.g., "wedding-cards/user123/card-abc.jpg"
  fileName: string;
  fileSize: number;
}

export interface StorageUploadResult {
  success: boolean;
  url?: string; // Public URL to access the file
  path?: string; // Storage path
  error?: string;
}

export interface IStorageService {
  /**
   * Upload a file to storage
   */
  upload(options: StorageUploadOptions): Promise<StorageUploadResult>;

  /**
   * Get public URL for a file
   */
  getUrl(path: string): Promise<string>;

  /**
   * Delete a file from storage
   */
  delete(path: string): Promise<boolean>;

  /**
   * Check if file exists
   */
  exists(path: string): Promise<boolean>;
}

