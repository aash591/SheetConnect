import { Type, Hash, Calendar, User, List, Mail, Globe, PlusCircle, RefreshCw, CircleDot, Paperclip } from 'lucide-react';

/** Column data types that can be chosen when creating or editing a field. */
export interface ColumnType {
    id: string;
    label: string;
    icon: React.ReactNode;
    description: string;
    category: 'basic' | 'advanced' | 'relation';
}

export const COLUMN_TYPES: ColumnType[] = [
    // Basic Types
    { id: 'text', label: 'Text', icon: <Type className="w-4 h-4" />, description: 'Text field with validation options', category: 'basic' },
    { id: 'number', label: 'Number', icon: <Hash className="w-4 h-4" />, description: 'Integer or decimal', category: 'basic' },
    { id: 'date', label: 'Date & Time', icon: <Calendar className="w-4 h-4" />, description: 'Date picker with format options', category: 'basic' },
    { id: 'created_at', label: 'Created At', icon: <PlusCircle className="w-4 h-4" />, description: 'Auto-filled creation timestamp', category: 'basic' },
    { id: 'updated_at', label: 'Updated At', icon: <RefreshCw className="w-4 h-4" />, description: 'Auto-updated modification timestamp', category: 'basic' },
    { id: 'who_did', label: 'Who Did', icon: <User className="w-4 h-4" />, description: 'Track who created or updated the entry', category: 'basic' },
    { id: 'attachment', label: 'Attachment', icon: <Paperclip className="w-4 h-4" />, description: 'Upload files and images', category: 'basic' },

    // Advanced Types
    { id: 'select', label: 'Single Select', icon: <CircleDot className="w-4 h-4" />, description: 'Select one option from list', category: 'advanced' },
    { id: 'multiselect', label: 'Multi Select', icon: <List className="w-4 h-4" />, description: 'Multiple choices', category: 'advanced' },
    { id: 'email', label: 'Email', icon: <Mail className="w-4 h-4" />, description: 'Email address', category: 'advanced' },
    { id: 'url', label: 'URL', icon: <Globe className="w-4 h-4" />, description: 'Web link', category: 'advanced' },
];
