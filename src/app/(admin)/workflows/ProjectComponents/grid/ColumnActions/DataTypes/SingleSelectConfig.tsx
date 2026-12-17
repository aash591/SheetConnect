import { forwardRef, useState, useEffect, useImperativeHandle } from 'react';
import { ChoiceSettings } from './ChoiceSettings';

interface SingleSelectConfigProps {
    initialConfig?: Record<string, any>;
    projectId?: string;
    excludeTableId?: string;
}

export const SingleSelectConfig = forwardRef<{ getConfig: () => any }, SingleSelectConfigProps>(({
    initialConfig = {},
    projectId,
    excludeTableId
}, ref) => {
    const [config, setConfig] = useState(initialConfig);
    const [dynamicOptions, setDynamicOptions] = useState<string[]>([]);
    const [loadingOptions, setLoadingOptions] = useState(false);

    const {
        options = [],
        displayStyle = 'search',
        radioStyle = 'default',
        dataSourceType = 'manual',
        sourceTableId,
        sourceColumnId
    } = config;

    // Ensure options is an array
    const optionsArray = Array.isArray(options) ? options : [];

    useImperativeHandle(ref, () => ({
        getConfig: () => config
    }));

    // Fetch dynamic options from table
    useEffect(() => {
        const fetchDynamicOptions = async () => {
            if (dataSourceType === 'table' && sourceTableId && sourceColumnId && projectId) {
                setLoadingOptions(true);
                try {
                    const response = await fetch(`/api/admin/sheet/${projectId}`, {
                        credentials: 'include',
                    });
                    const result = await response.json();

                    if (result.success && result.data?.tables) {
                        const sourceTable = result.data.tables.find((t: any) => t.id === sourceTableId);
                        if (sourceTable) {
                            if (Array.isArray(sourceTable.rows) && sourceTable.rows.length > 0) {
                                const targetColumn = sourceTable.columns?.find((c: any) => c.id === sourceColumnId);
                                const targetColumnName = targetColumn?.columnName || targetColumn?.name;

                                if (targetColumnName) {
                                    const values = sourceTable.rows
                                        .map((row: any) => {
                                            const cell = row[targetColumnName];
                                            let val: any = cell;

                                            // Handle Univer cell object structure
                                            if (typeof cell === 'object' && cell !== null) {
                                                val = cell.v ?? cell.m ?? null;
                                            }

                                            return val;
                                        })
                                        .filter((val: any) =>
                                            val !== undefined &&
                                            val !== null &&
                                            typeof val !== 'object' &&
                                            String(val).trim() !== ''
                                        )
                                        .map((val: any) => String(val));

                                    setDynamicOptions(Array.from(new Set(values)).slice(0, 4) as string[]);
                                } else {
                                    setDynamicOptions([]);
                                }
                            } else {
                                setDynamicOptions([]);
                            }
                        } else {
                            setDynamicOptions([]);
                        }
                    } else {
                        setDynamicOptions([]);
                    }
                } catch (error) {
                    console.error('Failed to fetch dynamic options:', error);
                    setDynamicOptions([]);
                } finally {
                    setLoadingOptions(false);
                }
            } else {
                setDynamicOptions([]);
            }
        };

        fetchDynamicOptions();
    }, [projectId, dataSourceType, sourceTableId, sourceColumnId]);

    const updateConfig = (updates: Record<string, any>) => {
        setConfig((prev: any) => ({ ...prev, ...updates }));
    };

    const handleAddOption = (option: string) => {
        if (optionsArray.includes(option)) return; // Prevent duplicates
        updateConfig({ options: [...optionsArray, option] });
    };

    const handleRemoveOption = (index: number) => {
        updateConfig({ options: optionsArray.filter((_, i) => i !== index) });
    };

    return (
        <ChoiceSettings
            multiple={false}
            projectId={projectId}
            excludeTableId={excludeTableId}
            dataSourceType={dataSourceType}
            sourceTableId={sourceTableId}
            sourceColumnId={sourceColumnId}
            options={dataSourceType === 'manual' ? optionsArray : dynamicOptions}
            loadingOptions={loadingOptions}
            listStyleId="radio"
            displayStyle={displayStyle}
            appearance={radioStyle}
            onSettingsChange={updateConfig}
            onAppearanceChange={(value) => updateConfig({ radioStyle: value })}
            onAddOption={handleAddOption}
            onRemoveOption={handleRemoveOption}
        />
    );
});

SingleSelectConfig.displayName = 'SingleSelectConfig';
