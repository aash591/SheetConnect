/**
 * Form Validation Service
 * Server-side validation for public form submissions
 */

import { getDrizzleDB } from '../drizzle/db';
import { tableColumns } from '../drizzle/schema/table-columns';
import { eq } from 'drizzle-orm';
import { excelSerialToJSDate } from '../utils/cell-value';

export interface ValidationError {
    field: string;
    message: string;
}

export interface ValidationResult {
    valid: boolean;
    errors: ValidationError[];
}

interface ColumnConfig {
    min?: number;
    max?: number;
    minLetters?: number;
    maxLetters?: number;
    minWords?: number;
    maxWords?: number;
    options?: string[];
    allowedDomains?: string[];
    excludedDomains?: string[];
    urlValidation?: {
        allowedProtocols?: string[];
    };
    dateValidation?: {
        startYear?: number;
        endYear?: number;
    };
    timeValidation?: {
        startTime?: string;
        endTime?: string;
    };
    allowedExtensions?: string[];
    maxFileSize?: number; // In MB
}

/**
 * Sanitize text input to prevent XSS
 */
function sanitizeText(input: string): string {
    if (typeof input !== 'string') return '';

    // Remove HTML tags
    let sanitized = input.replace(/<[^>]*>/g, '');

    // Remove script tags and event handlers
    sanitized = sanitized.replace(/javascript:/gi, '');
    sanitized = sanitized.replace(/on\w+\s*=/gi, '');

    // Remove null bytes
    sanitized = sanitized.replace(/\0/g, '');

    return sanitized.trim();
}

/**
 * Validate email format
 */
function isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}

/**
 * Validate URL format
 */
function isValidUrl(url: string): boolean {
    try {
        const urlObj = new URL(url);
        return ['http:', 'https:'].includes(urlObj.protocol);
    } catch {
        return false;
    }
}

/**
 * Validate stored attachment reference.
 * Accepts /api/file/ paths (IP-independent), local upload paths, and absolute URLs.
 */
function isValidAttachmentReference(value: string): boolean {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed) return false;

    if (trimmed.startsWith('/api/file/')) return true;
    if (trimmed.startsWith('/uploads/')) return true;
    if (trimmed.startsWith('/api/proxy/')) return true;
    return isValidUrl(trimmed);
}

/**
 * Validate date format and range
 */
function isValidDate(value: unknown, config?: ColumnConfig): { valid: boolean; error?: string } {
    // Date/datetime cells are stored as Excel serial numbers (see buildSerializedDateCell),
    // not date strings, so a plain `new Date(String(value))` always yields Invalid Date.
    let date: Date;
    if (typeof value === 'number' && Number.isFinite(value)) {
        date = excelSerialToJSDate(value);
    } else if (typeof value === 'string' && value.trim() !== '' && !isNaN(Number(value))) {
        date = excelSerialToJSDate(Number(value));
    } else {
        date = new Date(value as string);
    }

    if (isNaN(date.getTime())) {
        return { valid: false, error: 'Invalid date format' };
    }

    if (config?.dateValidation) {
        const year = date.getFullYear();
        if (config.dateValidation.startYear && year < config.dateValidation.startYear) {
            return { valid: false, error: `Date must be after ${config.dateValidation.startYear}` };
        }
        if (config.dateValidation.endYear && year > config.dateValidation.endYear) {
            return { valid: false, error: `Date must be before ${config.dateValidation.endYear}` };
        }
    }

    return { valid: true };
}

/**
 * Validate number
 */
function validateNumber(value: any, config?: ColumnConfig): { valid: boolean; error?: string } {
    const num = typeof value === 'string' ? parseFloat(value) : value;

    if (isNaN(num) || typeof num !== 'number') {
        return { valid: false, error: 'Must be a valid number' };
    }

    if (config?.min !== undefined && num < config.min) {
        return { valid: false, error: `Must be at least ${config.min}` };
    }

    if (config?.max !== undefined && num > config.max) {
        return { valid: false, error: `Must be at most ${config.max}` };
    }

    return { valid: true };
}

/**
 * Validate text
 */
function validateText(value: string, config?: ColumnConfig): { valid: boolean; error?: string } {
    if (typeof value !== 'string') {
        return { valid: false, error: 'Must be text' };
    }

    const text = value.trim();

    if (config?.minLetters !== undefined && text.length < config.minLetters) {
        return { valid: false, error: `Must be at least ${config.minLetters} characters` };
    }

    if (config?.maxLetters !== undefined && text.length > config.maxLetters) {
        return { valid: false, error: `Must be at most ${config.maxLetters} characters` };
    }

    if (config?.minWords !== undefined || config?.maxWords !== undefined) {
        const words = text.split(/\s+/).filter(w => w.length > 0);
        if (config.minWords !== undefined && words.length < config.minWords) {
            return { valid: false, error: `Must be at least ${config.minWords} words` };
        }
        if (config.maxWords !== undefined && words.length > config.maxWords) {
            return { valid: false, error: `Must be at most ${config.maxWords} words` };
        }
    }

    return { valid: true };
}

/**
 * Validate email
 */
function validateEmail(email: string, config?: ColumnConfig): { valid: boolean; error?: string } {
    if (!isValidEmail(email)) {
        return { valid: false, error: 'Invalid email format' };
    }

    if (config?.allowedDomains || config?.excludedDomains) {
        const domain = email.split('@')[1]?.toLowerCase();
        if (!domain) {
            return { valid: false, error: 'Invalid email format' };
        }

        if (config.excludedDomains && config.excludedDomains.includes(domain)) {
            return { valid: false, error: `Email domain ${domain} is not allowed` };
        }

        if (config.allowedDomains && config.allowedDomains.length > 0 && !config.allowedDomains.includes(domain)) {
            return { valid: false, error: `Email must be from one of: ${config.allowedDomains.join(', ')}` };
        }
    }

    return { valid: true };
}

/**
 * Validate URL
 */
function validateUrl(url: string, config?: ColumnConfig): { valid: boolean; error?: string } {
    if (!isValidUrl(url)) {
        return { valid: false, error: 'Invalid URL format. Must start with http:// or https://' };
    }

    if (config?.urlValidation?.allowedProtocols) {
        const urlObj = new URL(url);
        if (!config.urlValidation.allowedProtocols.includes(urlObj.protocol)) {
            return { valid: false, error: `URL protocol must be one of: ${config.urlValidation.allowedProtocols.join(', ')}` };
        }
    }

    return { valid: true };
}

/**
 * Validate select value
 */
function validateSelect(value: any, config?: ColumnConfig): { valid: boolean; error?: string } {
    if (config?.options && config.options.length > 0) {
        if (Array.isArray(value)) {
            // Multi-select
            const invalidValues = value.filter(v => !config.options!.includes(v));
            if (invalidValues.length > 0) {
                return { valid: false, error: `Invalid options: ${invalidValues.join(', ')}` };
            }
        } else {
            // Single select
            if (!config.options.includes(value)) {
                return { valid: false, error: `Invalid option. Must be one of: ${config.options.join(', ')}` };
            }
        }
    }

    return { valid: true };
}

/**
 * Extract value from Univer cell format
 */
function extractValue(cellData: any): any {
    if (cellData === null || cellData === undefined) return null;

    // Handle Univer cell format: { v: value, s: {...} }
    if (typeof cellData === 'object' && 'v' in cellData) {
        return cellData.v;
    }

    return cellData;
}

/**
 * Validate form submission data against column definitions
 */
export async function validateFormSubmission(
    tableId: string,
    data: Record<string, any>,
    requiredFields?: string[]
): Promise<ValidationResult> {
    const errors: ValidationError[] = [];
    const db = getDrizzleDB();

    // Get all columns for this table
    const columns = await db
        .select()
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId));

    // Create a map of columnName -> column
    const columnMap = new Map(columns.map(col => [col.columnName, col]));

    // Check required fields
    if (requiredFields) {
        for (const fieldName of requiredFields) {
            const value = extractValue(data[fieldName]);
            if (value === null || value === undefined || value === '') {
                const column = columnMap.get(fieldName);
                const displayName = column?.displayName || fieldName;
                errors.push({
                    field: fieldName,
                    message: `${displayName} is required`
                });
            }
        }
    }

    // Validate each field in the data
    for (const [columnName, cellData] of Object.entries(data)) {
        const column = columnMap.get(columnName);
        if (!column) {
            // Skip unknown columns (they'll be filtered out anyway)
            continue;
        }

        const value = extractValue(cellData);

        // Skip null/empty values (unless required, which is checked above)
        if (value === null || value === undefined || value === '') {
            continue;
        }

        const config = (column.data as ColumnConfig) || {};
        const dataType = column.dataType.toLowerCase();

        // Validate based on data type
        switch (dataType) {
            case 'number':
            case 'number': {
                const result = validateNumber(value, config);
                if (!result.valid) {
                    errors.push({ field: columnName, message: result.error || 'Invalid number' });
                }
                break;
            }

            case 'text':
            case 'textarea':
            case 'long_text': {
                // Sanitize text first
                const sanitized = sanitizeText(String(value));
                const result = validateText(sanitized, config);
                if (!result.valid) {
                    errors.push({ field: columnName, message: result.error || 'Invalid text' });
                }
                break;
            }

            case 'email': {
                const result = validateEmail(String(value), config);
                if (!result.valid) {
                    errors.push({ field: columnName, message: result.error || 'Invalid email' });
                }
                break;
            }

            case 'url': {
                const result = validateUrl(String(value), config);
                if (!result.valid) {
                    errors.push({ field: columnName, message: result.error || 'Invalid URL' });
                }
                break;
            }

            case 'date':
            case 'datetime':
            case 'created_at':
            case 'updated_at': {
                const result = isValidDate(value, config);
                if (!result.valid) {
                    errors.push({ field: columnName, message: result.error || 'Invalid date' });
                }
                break;
            }

            case 'select':
            case 'single_select': {
                const result = validateSelect(value, config);
                if (!result.valid) {
                    errors.push({ field: columnName, message: result.error || 'Invalid selection' });
                }
                break;
            }

            case 'multiselect':
            case 'multi_select': {
                if (!Array.isArray(value)) {
                    errors.push({ field: columnName, message: 'Must be an array for multi-select' });
                } else {
                    const result = validateSelect(value, config);
                    if (!result.valid) {
                        errors.push({ field: columnName, message: result.error || 'Invalid selections' });
                    }
                }
                break;
            }

            case 'attachment': {
                // File validation is handled separately in upload endpoint.
                // Here we validate the stored file reference format.
                if (!isValidAttachmentReference(String(value))) {
                    errors.push({ field: columnName, message: 'Invalid file URL' });
                }
                break;
            }

            // Skip validation for auto-generated fields
            case 'who_did':
            case 'created_by':
            case 'updated_by':
                break;

            default:
                // For unknown types, just sanitize if it's a string
                if (typeof value === 'string') {
                    sanitizeText(value);
                }
        }
    }

    return {
        valid: errors.length === 0,
        errors
    };
}

/**
 * Sanitize form data
 */
export function sanitizeFormData(data: Record<string, any>): Record<string, any> {
    const sanitized: Record<string, any> = {};

    for (const [key, value] of Object.entries(data)) {
        if (typeof value === 'string') {
            sanitized[key] = sanitizeText(value);
        } else if (typeof value === 'object' && value !== null) {
            // Handle Univer cell format
            if ('v' in value) {
                sanitized[key] = {
                    ...value,
                    v: typeof value.v === 'string' ? sanitizeText(value.v) : value.v
                };
            } else {
                sanitized[key] = value;
            }
        } else {
            sanitized[key] = value;
        }
    }

    return sanitized;
}
