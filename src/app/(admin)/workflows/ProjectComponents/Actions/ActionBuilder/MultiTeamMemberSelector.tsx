'use client';

import { useState, useEffect, useMemo } from 'react';
import { Label } from '@/components/ui/Label';
import { Input } from '@/components/ui/Input';
import { Checkbox } from '@/components/ui/Checkbox';
import { Loader2, Users, User, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Team {
    id: string;
    name: string;
    description?: string | null;
    memberCount?: number;
}

interface TeamMember {
    id: string;
    userId: string;
    userName: string;
    userEmail?: string;
    role: 'member' | 'lead';
    teamId?: string;
    teamName?: string;
}

export interface AssignmentSelection {
    teamIds: string[];
    memberIds: string[];
}

interface MultiTeamMemberSelectorProps {
    projectId?: string;
    value: AssignmentSelection;
    onChange: (value: AssignmentSelection) => void;
    label?: string;
    helpText?: string;
    className?: string;
}

export default function MultiTeamMemberSelector({
    projectId,
    value,
    onChange,
    label = 'Access & Assignment',
    helpText,
    className
}: MultiTeamMemberSelectorProps) {
    const [teams, setTeams] = useState<Team[]>([]);
    const [allMembers, setAllMembers] = useState<TeamMember[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Filter state
    const [searchTerm, setSearchTerm] = useState('');
    const [activeTab, setActiveTab] = useState<'teams' | 'members'>('teams');

    useEffect(() => {
        if (projectId) {
            fetchData();
        } else {
            setLoading(false);
        }
    }, [projectId]);

    const fetchData = async () => {
        if (!projectId) return;
        setLoading(true);
        setError(null);
        try {
            // Fetch teams
            const teamsResponse = await fetch(`/api/admin/projects/${projectId}/teams`, {
                credentials: 'include',
            });
            const teamsData = await teamsResponse.json();

            let loadedTeams: Team[] = [];
            if (teamsData.success) {
                loadedTeams = teamsData.data || [];
                setTeams(loadedTeams);
            } else {
                setError('Failed to load teams');
                setLoading(false);
                return;
            }

            // Fetch members from all teams in parallel for performance
            const memberPromises = loadedTeams.map(async (team) => {
                try {
                    const membersResponse = await fetch(`/api/admin/teams/${team.id}/members`, {
                        credentials: 'include',
                    });
                    const membersData = await membersResponse.json();
                    if (membersData.success && membersData.data) {
                        return membersData.data.map((m: any) => ({
                            ...m,
                            teamId: team.id,
                            teamName: team.name
                        }));
                    }
                    return [];
                } catch (err) {
                    console.error(`Failed to fetch members for team ${team.id}:`, err);
                    return [];
                }
            });

            const membersArrays = await Promise.all(memberPromises);

            // Deduplicate members across teams
            const membersMap = new Map<string, TeamMember>();
            membersArrays.flat().forEach((member: TeamMember) => {
                if (!membersMap.has(member.userId)) {
                    membersMap.set(member.userId, member);
                }
            });

            setAllMembers(Array.from(membersMap.values()));
        } catch (err) {
            console.error('Failed to fetch data:', err);
            setError('Failed to load data');
        } finally {
            setLoading(false);
        }
    };

    const handleTeamToggle = (teamId: string) => {
        const newTeamIds = value.teamIds.includes(teamId)
            ? value.teamIds.filter(id => id !== teamId)
            : [...value.teamIds, teamId];
        onChange({ ...value, teamIds: newTeamIds });
    };

    const handleMemberToggle = (memberId: string) => {
        const newMemberIds = value.memberIds.includes(memberId)
            ? value.memberIds.filter(id => id !== memberId)
            : [...value.memberIds, memberId];
        onChange({ ...value, memberIds: newMemberIds });
    };

    // Computations
    const filteredTeams = useMemo(() => {
        if (!searchTerm) return teams;
        const lowerTerm = searchTerm.toLowerCase();
        return teams.filter(t => t.name.toLowerCase().includes(lowerTerm));
    }, [teams, searchTerm]);

    const filteredMembers = useMemo(() => {
        if (!searchTerm) return allMembers;
        const lowerTerm = searchTerm.toLowerCase();
        return allMembers.filter(m =>
            m.userName.toLowerCase().includes(lowerTerm) ||
            (m.userEmail && m.userEmail.toLowerCase().includes(lowerTerm))
        );
    }, [allMembers, searchTerm]);

    const selectedTeams = useMemo(() =>
        teams.filter(team => value.teamIds.includes(team.id)),
        [teams, value.teamIds]);

    const selectedMembers = useMemo(() =>
        allMembers.filter(member => value.memberIds.includes(member.userId)),
        [allMembers, value.memberIds]);

    return (
        <div className={cn('space-y-4', className)}>
            <div className="space-y-1">
                <Label className="text-base font-semibold text-gray-900">{label}</Label>
                {helpText && <p className="text-sm text-slate-500">{helpText}</p>}
            </div>

            {loading ? (
                <div className="flex flex-col items-center justify-center p-8 border-2 border-slate-100 rounded-2xl bg-slate-50/50">
                    <Loader2 className="h-6 w-6 animate-spin text-primary mb-2" />
                    <span className="text-sm font-medium text-slate-500">Loading directory...</span>
                </div>
            ) : error ? (
                <div className="p-4 border-2 border-red-100 rounded-2xl bg-red-50/50 flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
                        <span className="text-status-red font-bold">!</span>
                    </div>
                    <span className="text-sm font-medium text-status-red">{error}</span>
                </div>
            ) : (
                <div className="flex flex-col border border-slate-200 rounded-xl overflow-hidden shadow-sm bg-card">
                    {/* Header: Search & Tabs */}
                    <div className="p-4 border-b border-slate-100 bg-slate-50/50 space-y-3">
                        {/* Search */}
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <Input
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search teams or people..."
                                className="pl-9 bg-card border-slate-200 focus:border-primary focus:ring-primary/20"
                            />
                        </div>

                        {/* Tabs */}
                        <div className="flex p-1 bg-slate-200/50 rounded-lg">
                            <button
                                type="button"
                                onClick={() => setActiveTab('teams')}
                                className={cn(
                                    "flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-md transition-all duration-200",
                                    activeTab === 'teams'
                                        ? "bg-card text-slate-900 shadow-sm"
                                        : "text-slate-500 hover:text-slate-700 hover:bg-slate-200/50"
                                )}
                            >
                                <Users className="h-4 w-4" />
                                Teams
                                <span className={cn(
                                    "px-1.5 py-0.5 rounded-full text-[10px]",
                                    activeTab === 'teams' ? "bg-slate-100 text-slate-900" : "bg-slate-200 text-slate-600"
                                )}>
                                    {filteredTeams.length}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('members')}
                                className={cn(
                                    "flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-md transition-all duration-200",
                                    activeTab === 'members'
                                        ? "bg-card text-slate-900 shadow-sm"
                                        : "text-slate-500 hover:text-slate-700 hover:bg-slate-200/50"
                                )}
                            >
                                <User className="h-4 w-4" />
                                People
                                <span className={cn(
                                    "px-1.5 py-0.5 rounded-full text-[10px]",
                                    activeTab === 'members' ? "bg-slate-100 text-slate-900" : "bg-slate-200 text-slate-600"
                                )}>
                                    {filteredMembers.length}
                                </span>
                            </button>
                        </div>
                    </div>

                    {/* Content List */}
                    <div className="h-[280px] overflow-y-auto overflow-x-hidden bg-card">
                        {activeTab === 'teams' ? (
                            <div className="p-2 space-y-1">
                                {filteredTeams.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center h-full py-12 text-slate-400">
                                        <Users className="h-8 w-8 mb-2 opacity-50" />
                                        <p className="text-sm">No teams found</p>
                                    </div>
                                ) : (
                                    filteredTeams.map((team) => {
                                        const isSelected = value.teamIds.includes(team.id);
                                        return (
                                            <label
                                                key={team.id}
                                                className={cn(
                                                    "flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all duration-200",
                                                    isSelected
                                                        ? "bg-blue-50/50 border-blue-200"
                                                        : "bg-card border-transparent hover:bg-slate-50 hover:border-slate-200"
                                                )}
                                            >
                                                <Checkbox
                                                    checked={isSelected}
                                                    onChange={() => handleTeamToggle(team.id)}
                                                    className={cn(
                                                        "mt-0.5 transition-colors",
                                                        isSelected ? "border-blue-500 data-[state=checked]:bg-blue-500" : ""
                                                    )}
                                                />
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className={cn("text-sm font-semibold", isSelected ? "text-status-blue" : "text-slate-900")}>
                                                            {team.name}
                                                        </span>
                                                        {team.memberCount !== undefined && (
                                                            <span className="text-xs text-slate-400">
                                                                • {team.memberCount} member{team.memberCount !== 1 ? 's' : ''}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {team.description && (
                                                        <div className="text-xs text-slate-500 truncate mt-0.5">
                                                            {team.description}
                                                        </div>
                                                    )}
                                                </div>
                                            </label>
                                        );
                                    })
                                )}
                            </div>
                        ) : (
                            <div className="p-2 space-y-1">
                                {filteredMembers.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center h-full py-12 text-slate-400">
                                        <User className="h-8 w-8 mb-2 opacity-50" />
                                        <p className="text-sm">No people found</p>
                                    </div>
                                ) : (
                                    filteredMembers.map((member) => {
                                        const isSelected = value.memberIds.includes(member.userId);
                                        return (
                                            <label
                                                key={member.userId}
                                                className={cn(
                                                    "flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all duration-200",
                                                    isSelected
                                                        ? "bg-purple-50/50 border-purple-200"
                                                        : "bg-card border-transparent hover:bg-slate-50 hover:border-slate-200"
                                                )}
                                            >
                                                <Checkbox
                                                    checked={isSelected}
                                                    onChange={() => handleMemberToggle(member.userId)}
                                                    className={cn(
                                                        "mt-0.5 transition-colors",
                                                        isSelected ? "border-purple-500 data-[state=checked]:bg-purple-500" : ""
                                                    )}
                                                />
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className={cn("text-sm font-semibold", isSelected ? "text-status-purple" : "text-slate-900")}>
                                                            {member.userName}
                                                        </span>
                                                        {member.role === 'lead' && (
                                                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-status-amber">
                                                                LEAD
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                                                        {member.userEmail && <span className="truncate">{member.userEmail}</span>}
                                                        {member.teamName && (
                                                            <>
                                                                <span className="text-slate-300">•</span>
                                                                <span className="text-slate-400 truncate max-w-[120px]">
                                                                    {member.teamName}
                                                                </span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            </label>
                                        );
                                    })
                                )}
                            </div>
                        )}
                    </div>

                    {/* Footer: Selected Summary */}
                    {(selectedTeams.length > 0 || selectedMembers.length > 0) && (
                        <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 text-xs">
                            <div className="flex items-center justify-between mb-2">
                                <span className="font-medium text-slate-500">
                                    Selected ({selectedTeams.length + selectedMembers.length})
                                </span>
                                {(value.teamIds.length > 0 || value.memberIds.length > 0) && (
                                    <button
                                        type="button"
                                        onClick={() => onChange({ teamIds: [], memberIds: [] })}
                                        className="text-slate-400 hover:text-status-red transition-colors"
                                    >
                                        Clear all
                                    </button>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pr-1 custom-scrollbar">
                                {selectedTeams.map((team) => (
                                    <div
                                        key={team.id}
                                        className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 bg-card text-status-blue rounded-md text-xs font-medium border border-blue-200 shadow-sm group"
                                    >
                                        {/* <Users className="h-3 w-3 opacity-50" /> */}
                                        <span>{team.name}</span>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                handleTeamToggle(team.id);
                                            }}
                                            className="ml-0.5 p-0.5 hover:bg-red-50 hover:text-status-red rounded-sm transition-colors"
                                        >
                                            <X className="h-3 w-3" />
                                        </button>
                                    </div>
                                ))}
                                {selectedMembers.map((member) => (
                                    <div
                                        key={member.userId}
                                        className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 bg-card text-status-purple rounded-md text-xs font-medium border border-purple-200 shadow-sm group"
                                    >
                                        {/* <User className="h-3 w-3 opacity-50" /> */}
                                        <span>{member.userName}</span>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                handleMemberToggle(member.userId);
                                            }}
                                            className="ml-0.5 p-0.5 hover:bg-red-50 hover:text-status-red rounded-sm transition-colors"
                                        >
                                            <X className="h-3 w-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
