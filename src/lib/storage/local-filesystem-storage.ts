/**
 * Local Filesystem Storage Provider
 * Stores files in the local filesystem under the project root.
 * Storage paths are expected to look like "uploads/..."
 */

import { promises as fs } from 'fs';
import path from 'path';
import { IStorageService, StorageUploadOptions, StorageUploadResult } from './storage-interface';

export class LocalFilesystemStorage implements IStorageService {
  private baseDir: string;
  private fileRoute: string;

  constructor() {
    // Resolve storage paths like "uploads/..." from the project root.
    this.baseDir = process.cwd();
    this.fileRoute = '/api/file';
  }

  /**
   * Upload file to local filesystem
   */
  async upload(options: StorageUploadOptions): Promise<StorageUploadResult> {
    try {
      const fullPath = path.join(this.baseDir, options.path);
      const dir = path.dirname(fullPath);

      // Create directory if it doesn't exist
      await fs.mkdir(dir, { recursive: true });

      // Write file
      await fs.writeFile(fullPath, options.file);

      // Generate the authenticated file API URL from the storage path.
      const url = path.posix.join(this.fileRoute, options.path);

      return {
        success: true,
        url,
        path: options.path
      };

    } catch (error) {
      console.error('Error uploading file to local storage:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Get public URL for a file
   */
  async getUrl(filePath: string): Promise<string> {
    return path.posix.join(this.fileRoute, filePath);
  }

  /**
   * Delete file from local filesystem
   */
  async delete(filePath: string): Promise<boolean> {
    try {
      const fullPath = path.join(this.baseDir, filePath);
      await fs.unlink(fullPath);
      return true;
    } catch (error) {
      console.error('Error deleting file from local storage:', error);
      return false;
    }
  }

  /**
   * Check if file exists
   */
  async exists(filePath: string): Promise<boolean> {
    try {
      const fullPath = path.join(this.baseDir, filePath);
      await fs.access(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}

