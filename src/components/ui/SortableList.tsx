'use client';

import React from 'react';
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    DragEndEvent,
    DragStartEvent,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
    useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface SortableListProps<T extends { id?: string; columnId?: string }> {
    items: T[];
    onReorder: (newItems: T[]) => void;
    renderItem: (item: T, index: number, dragProps: { isDragging: boolean; isDragOver: boolean; dragHandleProps: any }) => React.ReactNode;
    keyExtractor?: (item: T) => string;
    className?: string;
    enabled?: boolean;
    /** Use 'auto' when only a drag handle (marked touch-none) should block touch scrolling. */
    touchAction?: 'none' | 'auto';
}

export function SortableList<T extends { id?: string; columnId?: string }>({
    items,
    onReorder,
    renderItem,
    keyExtractor = (item) => item.columnId || item.id || '',
    className,
    enabled = true,
    touchAction = 'none',
}: SortableListProps<T>) {
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8, // Require 8px movement before drag starts - prevents accidental clicks/selection
            }
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;

        if (!over) return;

        if (active.id !== over.id) {
            const oldIndex = items.findIndex((item) => keyExtractor(item) === active.id);
            const newIndex = items.findIndex((item) => keyExtractor(item) === over.id);

            if (oldIndex !== -1 && newIndex !== -1) {
                onReorder(arrayMove(items, oldIndex, newIndex));
            }
        }
    };

    if (!enabled) {
        return (
            <div className={className}>
                {items.map((item, index) => (
                    <React.Fragment key={keyExtractor(item)}>
                        {renderItem(item, index, { isDragging: false, isDragOver: false, dragHandleProps: {} })}
                    </React.Fragment>
                ))}
            </div>
        )
    }

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
        >
            <SortableContext
                items={items.map(keyExtractor)}
                strategy={verticalListSortingStrategy}
            >
                <div className={className}>
                    {items.map((item, index) => (
                        <SortableItem key={keyExtractor(item)} id={keyExtractor(item)} touchAction={touchAction}>
                            {(dragProps) => renderItem(item, index, dragProps)}
                        </SortableItem>
                    ))}
                </div>
            </SortableContext>
        </DndContext>
    );
}

// Internal Item Wrapper for UseSortable hook
interface SortableItemProps {
    id: string;
    touchAction: 'none' | 'auto';
    children: (props: {
        isDragging: boolean;
        isDragOver: boolean;
        dragHandleProps: any;
    }) => React.ReactNode;
}

function SortableItem({ id, touchAction, children }: SortableItemProps) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
        isOver
    } = useSortable({ id });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 50 : 'auto',
        position: 'relative' as const,
        touchAction // Important for pointer inputs on mobile
    };

    return (
        <div ref={setNodeRef} style={style}>
            {children({
                isDragging,
                isDragOver: isOver,
                dragHandleProps: { ...attributes, ...listeners },
            })}
        </div>
    );
}
