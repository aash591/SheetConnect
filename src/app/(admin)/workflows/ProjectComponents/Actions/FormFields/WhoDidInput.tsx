import { User } from 'lucide-react';
import { FormFieldProps } from './types';
import {
    WHO_DID_DESC_CREATED,
    WHO_DID_DESC_UPDATED
} from '@workflows/grid/ColumnActions/DataTypes/WhoDidConfig';

export function WhoDidInput({ field, value, onChange }: FormFieldProps) {
    // Get the whoDidType from field config (stored in field.options or field config)
    const whoDidType = (field as any).whoDidType || 'created_by';
    const isCreatedBy = whoDidType === 'created_by';

    return (
        <div className="space-y-1.5">
            <div className="w-full flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-500 italic cursor-not-allowed">
                <User className="w-4 h-4 text-slate-400" />
                <span>Auto-generated</span>
            </div>
            <div className="mt-1.5">
                <p className="text-[11px] text-slate-500 font-medium">
                    {isCreatedBy ? WHO_DID_DESC_CREATED : WHO_DID_DESC_UPDATED}
                </p>
            </div>
        </div>
    );
}
