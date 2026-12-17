export const PROJECT_TRANSFER_FORMAT = 'sheetconnect-project';
export const PROJECT_TRANSFER_VERSION = 1;

export interface ProjectTransferOptions {
    sheetStructure: boolean;
    actionStructure: boolean;
    teamStructure: boolean;
    charts: boolean;
    data: boolean;
    attachments: boolean;
}

export interface ProjectTransferPackage {
    format: typeof PROJECT_TRANSFER_FORMAT;
    version: typeof PROJECT_TRANSFER_VERSION;
    exportedAt: string;
    options: ProjectTransferOptions;
    project: {
        name: string;
        description: string | null;
        status: string | null;
    };
    content: {
        tables: Record<string, unknown>[];
        columns: Record<string, unknown>[];
        workflows: Record<string, unknown>[];
        teams: Record<string, unknown>[];
        charts: Record<string, unknown>[];
        rows: Record<string, unknown>[];
        cells: Record<string, unknown>[];
        sharedFormulas: Record<string, unknown>[];
        attachments: Array<{
            cellId: string;
            columnId: string;
            archivePath: string;
            originalFileName: string;
        }>;
        styles: {
            fonts: Record<string, unknown>[];
            fills: Record<string, unknown>[];
            borders: Record<string, unknown>[];
            alignments: Record<string, unknown>[];
            styles: Record<string, unknown>[];
        };
    };
}

export const DEFAULT_PROJECT_TRANSFER_OPTIONS: ProjectTransferOptions = {
    sheetStructure: true,
    actionStructure: true,
    teamStructure: true,
    charts: true,
    data: true,
    attachments: true,
};
