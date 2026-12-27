'use client';

import { ClipboardList } from 'lucide-react';

export default function TaskBuilderPage() {
    return (
        <div className="h-full flex flex-col">
            <div className="flex-1 min-h-0 overflow-hidden p-6 motion-safe:animate-fade-in">
                <div className="flex items-center justify-center h-full">
                    <div className="text-center">
                        <ClipboardList className="h-12 w-12 text-gray-400 mx-auto mb-4" />
                        <h2 className="text-xl font-semibold text-gray-900 mb-2">Task Builder</h2>
                        <p className="text-gray-500">Task builder functionality coming soon...</p>
                    </div>
                </div>
            </div>
        </div>
    );
}
