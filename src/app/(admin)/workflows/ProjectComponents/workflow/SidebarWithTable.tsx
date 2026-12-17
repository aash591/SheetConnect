'use client';

import React, { ReactNode } from 'react';
import {
    DndContext,
    KeyboardSensor,
    PointerSensor,
    closestCenter,
    type DragEndEvent,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import {
    SortableContext,
    rectSortingStrategy,
    sortableKeyboardCoordinates,
    useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SidebarItem {
    id: string;
    label: string;
    icon?: React.ElementType;
    badge?: number | string;
    onClick?: () => void;
    active?: boolean;
    children?: SidebarItem[];
}

interface SidebarWithTableProps {
    // Sidebar props
    sidebarTitle: string;
    sidebarItems: SidebarItem[];
    sidebarFooter?: ReactNode;
    onSidebarItemClick?: (item: SidebarItem) => void;
    /** Enables drag-to-reorder for top-level sidebar items. */
    sidebarItemsDraggable?: boolean;
    onSidebarItemsReorder?: (activeId: string, overId: string) => void;
    sidebarWidth?: string;

    // Table props
    tableTitle?: string;
    tableActions?: ReactNode;
    tableContent: ReactNode;

    // Layout props
    className?: string;
    sidebarClassName?: string;
    tableClassName?: string;
}

function SortableSidebarItem({ id, children }: { id: string; children: ReactNode }) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id });

    return (
        <div
            ref={setNodeRef}
            style={{ transform: CSS.Transform.toString(transform), transition }}
            className={cn('touch-none cursor-grab active:cursor-grabbing', isDragging && 'z-10 opacity-50')}
            {...attributes}
            {...listeners}
        >
            {children}
        </div>
    );
}

export default function SidebarWithTable({
    sidebarTitle,
    sidebarItems,
    sidebarFooter,
    onSidebarItemClick,
    sidebarItemsDraggable = false,
    onSidebarItemsReorder,
    sidebarWidth = 'w-64',
    tableTitle,
    tableActions,
    tableContent,
    className,
    sidebarClassName,
    tableClassName
}: SidebarWithTableProps) {
    const [expandedItems, setExpandedItems] = React.useState<Set<string>>(new Set());
    const [isMobileDetailOpen, setIsMobileDetailOpen] = React.useState(false);
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );
    const canReorderSidebarItems = sidebarItemsDraggable && Boolean(onSidebarItemsReorder);

    const handleSidebarDragEnd = ({ active, over }: DragEndEvent) => {
        if (!canReorderSidebarItems || !over || active.id === over.id) return;
        onSidebarItemsReorder?.(String(active.id), String(over.id));
    };

    const toggleExpand = (itemId: string) => {
        setExpandedItems(prev => {
            const next = new Set(prev);
            if (next.has(itemId)) {
                next.delete(itemId);
            } else {
                next.add(itemId);
            }
            return next;
        });
    };

    const renderSidebarItem = (item: SidebarItem, level: number = 0) => {
        const hasChildren = item.children && item.children.length > 0;
        const isExpanded = expandedItems.has(item.id);
        const Icon = item.icon;

        const content = (
            <>
                <div
                    onClick={() => {
                        if (hasChildren) {
                            toggleExpand(item.id);
                        }
                        if (item.onClick) {
                            item.onClick();
                        }
                        if (onSidebarItemClick) {
                            onSidebarItemClick(item);
                        }
                        // On phones, details are shown in the right-side drawer.
                        // This state is harmless on desktop where the panel is inline.
                        setIsMobileDetailOpen(true);
                    }}
                    className={cn(
                        "flex shrink-0 items-center justify-between rounded-md px-3 py-2 text-sm whitespace-nowrap transition-all duration-200 ease-in-out cursor-pointer md:whitespace-normal",
                        level > 0 && "ml-4",
                        item.active
                            ? 'bg-blue-50 text-status-blue font-medium md:translate-x-1'
                            : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 md:hover:translate-x-1'
                    )}
                >
                    <div className="flex items-center flex-1 min-w-0">
                        {Icon && (
                            <Icon className={cn(
                                "h-4 w-4 mr-2 flex-shrink-0",
                                item.active ? 'text-status-blue' : 'text-gray-400'
                            )} />
                        )}
                        <span className="truncate flex-1">{item.label}</span>
                        {item.badge !== undefined && (
                            <span className={cn(
                                "ml-2 px-2 py-0.5 text-xs rounded-full flex-shrink-0",
                                item.active
                                    ? 'bg-blue-100 text-status-blue'
                                    : 'bg-gray-100 text-gray-600'
                            )}>
                                {item.badge}
                            </span>
                        )}
                    </div>
                    {hasChildren && (
                        <span className={cn(
                            "ml-2 transition-transform",
                            isExpanded && "rotate-90"
                        )}>
                            ▶
                        </span>
                    )}
                </div>
                {hasChildren && isExpanded && (
                    <div className="mt-1">
                        {item.children!.map(child => renderSidebarItem(child, level + 1))}
                    </div>
                )}
            </>
        );

        if (canReorderSidebarItems && level === 0 && !hasChildren) {
            return <SortableSidebarItem key={item.id} id={item.id}>{content}</SortableSidebarItem>;
        }

        return <div key={item.id}>{content}</div>;
    };

    const activeItemId = React.useMemo(() => {
        const findActive = (items: SidebarItem[]): string | undefined => {
            for (const item of items) {
                if (item.active) return item.id;
                if (item.children) {
                    const found = findActive(item.children);
                    if (found) return found;
                }
            }
        };
        return findActive(sidebarItems);
    }, [sidebarItems]);

    React.useEffect(() => {
        if (!activeItemId) {
            setIsMobileDetailOpen(false);
        }
    }, [activeItemId]);

    const isDrawerOpen = isMobileDetailOpen && Boolean(activeItemId);

    return (
        <div className={cn("relative flex h-full min-h-0 flex-row bg-gray-50", className)}>
            {/* Sidebar */}
            <div className={cn(
                "flex h-full w-64 shrink-0 flex-col border-r border-gray-200 bg-card",
                sidebarWidth,
                sidebarClassName
            )}>
                {/* Sidebar Header */}
                <div className="border-b border-gray-100 p-4">
                    <h2 className="text-sm font-bold uppercase tracking-wide text-gray-800">
                        {sidebarTitle}
                    </h2>
                </div>

                {/* Sidebar Items */}
                <DndContext
                    sensors={canReorderSidebarItems ? sensors : undefined}
                    collisionDetection={closestCenter}
                    onDragEnd={handleSidebarDragEnd}
                >
                    <SortableContext
                        items={canReorderSidebarItems ? sidebarItems.map(item => item.id) : []}
                        strategy={rectSortingStrategy}
                    >
                        <div className="flex flex-1 flex-col space-y-1 overflow-y-auto p-2">
                            {sidebarItems.length === 0 ? (
                                <div className="p-4 text-center">
                                    <p className="text-xs text-gray-400">No items found</p>
                                </div>
                            ) : (
                                sidebarItems.map(item => renderSidebarItem(item))
                            )}
                        </div>
                    </SortableContext>
                </DndContext>

                {/* Sidebar Footer */}
                {sidebarFooter && (
                    <div className="border-t border-gray-100 p-3">
                        {sidebarFooter}
                    </div>
                )}
            </div>

            {/* Mobile drawer backdrop */}
            <button
                type="button"
                aria-label="Close details"
                onClick={() => setIsMobileDetailOpen(false)}
                className={cn(
                    'absolute inset-0 z-30 bg-neutral-950/25 transition-opacity duration-300 md:hidden',
                    isDrawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
                )}
            />

            {/* Table Content */}
            <div className={cn(
                // The drawer covers the complete mobile content area below the
                // project tabs, so no truncated sidebar items remain visible.
                'absolute inset-0 z-40 flex min-w-0 flex-col overflow-hidden bg-gray-50 shadow-2xl transition-transform duration-300 ease-out md:static md:z-auto md:w-auto md:flex-1 md:translate-x-0 md:shadow-none',
                isDrawerOpen ? 'translate-x-0' : 'translate-x-full',
                tableClassName
            )}>
                {/* Table Header */}
                {(tableTitle || tableActions) && (
                    <div className="flex flex-col gap-2 border-b border-gray-200 bg-card px-3 py-3 sm:px-4 md:flex-row md:items-center md:justify-between md:px-6 md:py-4">
                        <div className="relative flex min-w-0 items-center justify-center md:justify-start">
                            <button
                                type="button"
                                aria-label="Close details"
                                onClick={() => setIsMobileDetailOpen(false)}
                                className="absolute left-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 md:hidden"
                            >
                                <X className="h-5 w-5" />
                            </button>
                            {tableTitle && (
                                <h3 className="w-full truncate px-8 text-center text-base font-semibold text-gray-900 md:w-auto md:px-0 md:text-left md:text-lg">{tableTitle}</h3>
                            )}
                        </div>
                        {tableActions && (
                            <div className="hidden md:block md:w-auto">
                                {tableActions}
                            </div>
                        )}
                    </div>
                )}

                {/* Table Content */}
                <div className="flex-1 overflow-y-auto bg-gray-50/50 p-3 sm:p-4 md:p-6">
                    <div
                        key={activeItemId || 'empty'}
                        className="animate-fade-in h-full"
                    >
                        {tableContent}
                    </div>
                </div>

                {/* Keep management controls within reach on phones without
                    using valuable space in the title header. */}
                {tableActions && (
                    <div className="border-t border-slate-200 bg-card p-3 shadow-[0_-4px_14px_rgba(15,23,42,0.06)] md:hidden">
                        {tableActions}
                    </div>
                )}
            </div>
        </div>
    );
}
