'use client';

import { useState } from 'react';
import { Bell, Mail, MessageSquare, Smartphone, AlertCircle } from 'lucide-react';
import { Label } from '@/components/ui/Label';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { cn } from '@/lib/utils';

export type NotificationChannel = 'push' | 'email' | 'sms' | 'in_app';

export interface NotificationConfig {
    channel: NotificationChannel;
    title: string;
    message: string;
    recipient: 'assigned_user' | 'team' | 'custom';
    customRecipient?: string;
}

interface NotificationChannelOption {
    id: NotificationChannel;
    name: string;
    icon: React.ElementType;
    available: boolean;
}

const channels: NotificationChannelOption[] = [
    {
        id: 'in_app',
        name: 'In-app',
        icon: Bell,
        available: true,
    },
    {
        id: 'push',
        name: 'Push',
        icon: Smartphone,
        available: false,
    },
    {
        id: 'email',
        name: 'Email',
        icon: Mail,
        available: false,
    },
    {
        id: 'sms',
        name: 'SMS',
        icon: MessageSquare,
        available: false,
    },
];

interface NotificationActionConfigProps {
    config: NotificationConfig;
    onChange: (config: NotificationConfig) => void;
    className?: string;
}

export function NotificationActionConfig({ config, onChange, className }: NotificationActionConfigProps) {
    const [selectedChannel, setSelectedChannel] = useState<NotificationChannel>(config.channel || 'in_app');

    const handleChannelChange = (channel: NotificationChannel) => {
        const channelOption = channels.find(c => c.id === channel);
        if (channelOption?.available) {
            setSelectedChannel(channel);
            onChange({ ...config, channel });
        }
    };

    return (
        <div className={cn('space-y-3', className)}>
            {/* Channel Selection */}
            <div className="space-y-2">
                <h2 id="notification-channel" className="text-sm font-medium">Notification channel</h2>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-labelledby="notification-channel">
                    {channels.map((channel) => {
                        const Icon = channel.icon;
                        const isSelected = selectedChannel === channel.id;

                        return (
                            <button
                                key={channel.id}
                                type="button"
                                onClick={() => handleChannelChange(channel.id)}
                                disabled={!channel.available}
                                aria-pressed={isSelected}
                                className={cn(
                                    'flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-sm',
                                    isSelected
                                        ? 'border-primary-line bg-primary-soft text-primary'
                                        : 'border-border text-muted-foreground',
                                    !channel.available && 'cursor-not-allowed'
                                )}
                            >
                                <Icon className="size-4 shrink-0" aria-hidden="true" />
                                <span>{channel.name}</span>
                                {!channel.available && <span className="text-xs text-muted-foreground">(Unavailable)</span>}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Notification Content */}
            <div className="space-y-2.5 border-t border-border pt-3">
                <div className="space-y-2">
                    <Label htmlFor="notification-title" className="popup-label" required>
                        Title
                    </Label>
                    <Input
                        id="notification-title"
                        value={config.title}
                        onChange={(e) => onChange({ ...config, title: e.target.value })}
                        placeholder="e.g., New Task Assigned"
                        className="h-9 rounded-md"
                    />
                </div>

                <div className="space-y-2">
                    <Label htmlFor="notification-message" className="popup-label" required>
                        Message
                    </Label>
                    <Textarea
                        id="notification-message"
                        value={config.message}
                        onChange={(e) => onChange({ ...config, message: e.target.value })}
                        placeholder="e.g., You have a new task: {{task_name}}"
                        rows={3}
                        className="min-h-16 rounded-md"
                    />
                    <p className="popup-input-help">
                        Use {'{{field_name}}'} to include dynamic values from the row
                    </p>
                </div>
            </div>

            {/* Dummy Notice */}
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                <AlertCircle className="size-4 shrink-0 text-status-amber" />
                <div>
                    <h4 className="text-sm font-semibold text-status-amber">Delivery is in preview</h4>
                    <p className="text-xs text-status-amber mt-1">
                        Notification actions log messages during preview. Delivery is disabled.
                    </p>
                </div>
            </div>

            {/* Preview Card */}
            <div className="space-y-2">
                <h2 className="text-sm font-medium">Message preview</h2>
                <div className="rounded-md border border-border bg-background p-3">
                    <div className="flex items-start gap-3">
                        <Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                            <h5 className="text-sm font-semibold text-foreground truncate">
                                {config.title || 'Notification Title'}
                            </h5>
                            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                {config.message || 'Notification message will appear here...'}
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

// Default notification config
export const defaultNotificationConfig: NotificationConfig = {
    channel: 'in_app',
    title: '',
    message: '',
    recipient: 'assigned_user',
};
