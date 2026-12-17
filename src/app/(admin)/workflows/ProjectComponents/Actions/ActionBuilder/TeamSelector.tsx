'use client';

import { useState, useEffect } from 'react';
import { Label } from '@/components/ui/Label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Loader2, Users } from 'lucide-react';

interface Team {
    id: string;
    name: string;
    description?: string | null;
}

interface TeamSelectorProps {
    value?: string;
    onValueChange: (value: string) => void;
    required?: boolean;
    label?: string;
    helpText?: string;
    className?: string;
}

export default function TeamSelector({
    value,
    onValueChange,
    required = false,
    label = 'Team',
    helpText,
    className
}: TeamSelectorProps) {
    const [teams, setTeams] = useState<Team[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        fetchTeams();
    }, []);

    const fetchTeams = async () => {
        try {
            setLoading(true);
            const response = await fetch('/api/admin/teams', {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setTeams(data.data);
            } else {
                setError('Failed to load teams');
            }
        } catch (err) {
            console.error('Failed to fetch teams:', err);
            setError('Failed to load teams');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={`space-y-2 ${className || ''}`}>
            <Label htmlFor="team-selector" className="popup-label" required={required}>
                {label}
            </Label>
            {loading ? (
                <div className="flex items-center gap-2 p-2 border-2 border-slate-200 rounded-2xl bg-slate-50">
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                    <span className="text-sm text-slate-500">Loading teams...</span>
                </div>
            ) : error ? (
                <div className="p-2 border-2 border-red-200 rounded-2xl bg-red-50">
                    <span className="text-sm text-status-red">{error}</span>
                </div>
            ) : teams.length > 0 ? (
                <>
                    <Select value={value || undefined} onValueChange={onValueChange} required={required}>
                        <SelectTrigger id="team-selector" className="premium-input">
                            <SelectValue placeholder="Select a team" />
                        </SelectTrigger>
                        <SelectContent className="z-[99999] bg-card">
                            {teams.map((team) => (
                                <SelectItem key={team.id} value={team.id}>
                                    <div className="flex items-center gap-2">
                                        <Users className="h-4 w-4 text-slate-400" />
                                        <div className="text-left">
                                            <div className="font-medium">{team.name}</div>
                                            {team.description && (
                                                <div className="text-xs text-slate-500">{team.description}</div>
                                            )}
                                        </div>
                                    </div>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {helpText && (
                        <p className="popup-input-help">{helpText}</p>
                    )}
                </>
            ) : (
                <div className="p-2 border-2 border-yellow-200 rounded-2xl bg-yellow-50">
                    <div className="flex items-center gap-2 text-status-yellow">
                        <Users className="h-4 w-4" />
                        <span className="text-sm">No teams available. Create teams first.</span>
                    </div>
                </div>
            )}
        </div>
    );
}
