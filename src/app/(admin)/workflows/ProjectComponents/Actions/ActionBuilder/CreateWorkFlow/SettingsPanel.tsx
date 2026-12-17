'use client';

import React from 'react';
import { Table2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import MultiTeamMemberSelector from '../MultiTeamMemberSelector';
import type { AssignmentSelection } from '../MultiTeamMemberSelector';
import { TriggerSelector } from '../TriggerSelector';
import type { TriggerType, FieldChangedConfig } from '../TriggerSelector';
import { TriggerConfig } from '../TriggerConfig';
import { DueDateConfigSection } from '../DueDateConfig';
import type { DueDateConfig } from '../DueDateConfig';
import type { ActionType } from '../ActionTypeSelector';

export interface ActionSettings {
    triggerType: TriggerType;
    fieldChangedConfig: FieldChangedConfig | null;
    dueDateConfig: DueDateConfig | null;
    assignments: AssignmentSelection;
    allowEditAfterSubmit: boolean;
    allowTeamMemberEdit: boolean;
}

interface SettingsPanelProps {
    projectId?: string;
    actionType: ActionType;
    sheetId: string;
    sheetColumns: any[];
    settings: ActionSettings;
    onChange: (patch: Partial<ActionSettings>) => void;
}

function Card({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
    return (
        <section id={id} className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4">
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            {children}
        </section>
    );
}

function CheckRow({ checked, onChange, title, help, nested }: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    title: string;
    help: string;
    nested?: boolean;
}) {
    return (
        <label className={cn('flex cursor-pointer items-start gap-3', nested && 'ml-7')}>
            <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onChange(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 rounded border-input accent-primary"
            />
            <span>
                <span className="block text-sm font-medium text-foreground">{title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{help}</span>
            </span>
        </label>
    );
}

export function SettingsPanel({ projectId, actionType, sheetId, sheetColumns, settings, onChange }: SettingsPanelProps) {
    const { triggerType, fieldChangedConfig, dueDateConfig } = settings;

    return (
        <div className="space-y-3">
            <Card id="settings-trigger" title="Trigger">
                <TriggerSelector
                    value={triggerType}
                    onChange={(value) => onChange({ triggerType: value })}
                    allowManual={actionType === 'form'}
                />

                {!sheetId && (
                    <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-status-amber">
                        <Table2 className="h-3.5 w-3.5 flex-shrink-0" />
                        Choose the sheet on the first tab to finish setting up the trigger.
                    </p>
                )}

                {triggerType === 'field_changed' && sheetId && (
                    <TriggerConfig
                        projectId={projectId}
                        tableId={sheetId}
                        config={fieldChangedConfig}
                        onChange={(config) => onChange({ fieldChangedConfig: config })}
                    />
                )}

                {sheetId && (
                    <div className="border-t border-border pt-3">
                        <DueDateConfigSection
                            tableColumns={sheetColumns}
                            config={dueDateConfig}
                            onChange={(config) => onChange({ dueDateConfig: config })}
                        />
                    </div>
                )}
            </Card>
        </div>
    );
}

export function PermissionsPanel({ projectId, actionType, settings, onChange }: Omit<SettingsPanelProps, 'sheetId' | 'sheetColumns'>) {
    return (
        <div className="space-y-3">
            <Card title="Who can use this action">
                <MultiTeamMemberSelector
                    projectId={projectId}
                    value={settings.assignments}
                    onChange={(value) => onChange({ assignments: value })}
                    label=""
                    helpText={actionType === 'form'
                        ? 'Choose the teams and individual members who can access this action and its submissions.'
                        : 'Choose the teams and individual members assigned to this action.'}
                />
            </Card>

            {actionType === 'form' && (
                <Card title="Response editing">
                    <CheckRow
                        checked={settings.allowEditAfterSubmit}
                        onChange={(checked) => onChange({ allowEditAfterSubmit: checked })}
                        title="Allow users to edit responses after submission"
                        help={settings.allowEditAfterSubmit
                            ? 'Users can view and edit their submitted entries from the dashboard.'
                            : 'Users can only view their submitted entries (read-only).'}
                    />
                    {settings.allowEditAfterSubmit && (
                        <CheckRow
                            nested
                            checked={settings.allowTeamMemberEdit}
                            onChange={(checked) => onChange({ allowTeamMemberEdit: checked })}
                            title="Allow team members to edit each other's submissions"
                            help={settings.allowTeamMemberEdit
                                ? 'Any assigned team member can edit submissions made by other members.'
                                : 'Members can only edit their own submissions.'}
                        />
                    )}
                </Card>
            )}
        </div>
    );
}
