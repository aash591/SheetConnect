'use client';

// Loading and error state components for UniverSheet

import React from 'react';

interface LoadingSpinnerProps {
    message?: string;
}

export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
    message = 'Loading spreadsheet...'
}) => {
    return (
        <div className="w-full h-full flex items-center justify-center bg-gray-50 ">
            <div className="flex flex-col items-center gap-2">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                <span className="text-muted-foreground">{message}</span>
            </div>
        </div>
    );
};

interface ErrorDisplayProps {
    error: string;
    onRetry: () => void;
}

export const ErrorDisplay: React.FC<ErrorDisplayProps> = ({ error, onRetry }) => {
    return (
        <div className="w-full h-full flex items-center justify-center bg-gray-50 ">
            <div className="flex flex-col items-center gap-4 p-6 bg-card rounded-lg shadow-lg max-w-md">
                <div className="text-status-red text-4xl">⚠️</div>
                <h3 className="text-lg font-semibold text-gray-900 ">
                    Failed to Load Spreadsheet
                </h3>
                <p className="text-gray-600 text-center">
                    {error}
                </p>
                <button
                    onClick={onRetry}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    Retry
                </button>
            </div>
        </div>
    );
};

interface ErrorOverlayProps {
    error: string;
    onRetry: () => void;
}

export const ErrorOverlay: React.FC<ErrorOverlayProps> = ({ error, onRetry }) => {
    return (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-card/90 backdrop-blur-sm">
            <div className="text-status-red text-4xl mb-2">⚠️</div>
            <h3 className="text-lg font-semibold text-gray-900">Error Loading Sheet</h3>
            <p className="text-gray-600 mb-4">{error}</p>
            <button
                onClick={onRetry}
                className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
            >
                Retry
            </button>
        </div>
    );
};
