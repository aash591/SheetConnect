import { useState, useEffect, forwardRef, useImperativeHandle } from 'react';
import { ChoiceSettings } from './ChoiceSettings';

interface MultiSelectConfigProps {
    initialConfig?: Record<string, any>;
    projectId?: string;
    excludeTableId?: string;
}

export const MultiSelectConfig = forwardRef<{ getConfig: () => any }, MultiSelectConfigProps>(({
    initialConfig = {},
    projectId,
    excludeTableId
}, ref) => {
    // Map radioStyle to styleVariant for internal use
    const normalizedInitialConfig = { ...initialConfig };
    if (normalizedInitialConfig.radioStyle && !normalizedInitialConfig.styleVariant) {
        normalizedInitialConfig.styleVariant = normalizedInitialConfig.radioStyle;
    }

    const [config, setConfig] = useState(normalizedInitialConfig);
    const [previewOptions, setPreviewOptions] = useState<string[]>([]);
    const [isLoadingPreview, setIsLoadingPreview] = useState(false);

    const {
        options = [],
        displayStyle = 'search',
        styleVariant = 'default',
        dataSourceType = 'manual',
        sourceTableId,
        sourceColumnId
    } = config;

    // Filter out duplicates and empty strings from manual options
    const uniqueOptions = Array.from(new Set((Array.isArray(options) ? options : []).filter(o => o.trim() !== '')));

    useImperativeHandle(ref, () => ({
        getConfig: () => {
            // Map styleVariant to radioStyle for backend compatibility
            const configToReturn = { ...config };
            if (configToReturn.styleVariant) {
                configToReturn.radioStyle = configToReturn.styleVariant;
            }
            return configToReturn;
        }
    }));

    const updateConfig = (updates: Record<string, any>) => {
        setConfig((prev: any) => ({ ...prev, ...updates }));
    };

    const handleAddOption = (option: string) => {
        if (uniqueOptions.includes(option)) return;
        updateConfig({ options: [...uniqueOptions, option] });
    };

    const handleRemoveOption = (index: number) => {
        updateConfig({ options: uniqueOptions.filter((_, i) => i !== index) });
    };

    // Fetch dynamic options for preview
    useEffect(() => {
        const fetchPreviewOptions = async () => {
            if (dataSourceType === 'table' && sourceTableId && sourceColumnId && projectId) {
                setIsLoadingPreview(true);
                try {
                    const response = await fetch(`/api/admin/sheet/${projectId}`, { credentials: 'include' });
                    const result = await response.json();

                    if (result.success && result.data?.tables) {
                        const table = result.data.tables.find((t: any) => t.id === sourceTableId);
                        const column = table?.columns?.find((c: any) => c.id === sourceColumnId);
                        const colName = column?.columnName || column?.name;

                        if (table?.rows && colName) {
                            const values = table.rows
                                .map((row: any) => {
                                    const cell = row[colName];
                                    return (typeof cell === 'object' && cell !== null) ? (cell.v ?? cell.m ?? '') : String(cell ?? '');
                                })
                                .filter((v: string) => v && v.trim() !== '')
                                .slice(0, 5); // Just take first 5 for preview

                            setPreviewOptions(Array.from(new Set(values)));
                        } else {
                            setPreviewOptions([]);
                        }
                    }
                } catch (error) {
                    console.error("Failed to fetch preview options", error);
                    setPreviewOptions([]);
                } finally {
                    setIsLoadingPreview(false);
                }
            } else {
                setPreviewOptions([]);
            }
        };

        fetchPreviewOptions();
    }, [dataSourceType, sourceTableId, sourceColumnId, projectId]);

    return (
        <ChoiceSettings
            multiple
            projectId={projectId}
            excludeTableId={excludeTableId}
            dataSourceType={dataSourceType}
            sourceTableId={sourceTableId}
            sourceColumnId={sourceColumnId}
            options={dataSourceType === 'manual' ? (uniqueOptions as string[]) : previewOptions}
            loadingOptions={isLoadingPreview}
            listStyleId="list"
            displayStyle={displayStyle}
            appearance={styleVariant}
            onSettingsChange={updateConfig}
            onAppearanceChange={(value) => updateConfig({ styleVariant: value })}
            onAddOption={handleAddOption}
            onRemoveOption={handleRemoveOption}
        />
    );
});

MultiSelectConfig.displayName = "MultiSelectConfig";
