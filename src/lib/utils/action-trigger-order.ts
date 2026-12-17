interface TriggerOrderedAction {
    id: string;
    name: string;
    stageNumber: number | null;
    tableId: string | null;
    formConfig: unknown;
}

interface ActionConfig {
    actionType?: string;
    trigger?: {
        type?: string;
        tableId?: string | null;
        fieldChangedConfig?: { columnId?: string; operator?: string; value?: unknown };
    };
    fields?: Array<{ columnId?: string; id?: string; mode?: string } | null>;
    onSubmitActions?: { updateColumn?: { columnId?: string; value?: string } };
}

export function sortActionsByTriggerStep<T extends TriggerOrderedAction>(
    actions: readonly T[],
    compareFallback?: (left: T, right: T) => number,
): T[] {
    const configOf = (action: T) => action.formConfig as ActionConfig | null | undefined;
    const triggerOrder = (action: T) => {
        const type = configOf(action)?.trigger?.type;
        return type === 'row_created' ? 1 : type === 'field_changed' ? 2 : 0;
    };
    const fallbackOrder = [...actions].sort(compareFallback ?? ((left, right) =>
        (left.stageNumber ?? Number.MAX_SAFE_INTEGER) - (right.stageNumber ?? Number.MAX_SAFE_INTEGER)
        || triggerOrder(left) - triggerOrder(right)
        || left.name.localeCompare(right.name, undefined, { numeric: true })
        || left.id.localeCompare(right.id)
    ));

    const explicitWriters = new Map<string, Map<string, string | undefined>>();
    const formWriters = new Map<string, Map<string, string | undefined>>();
    const addWriter = (
        writers: Map<string, Map<string, string | undefined>>,
        tableId: string | null | undefined,
        columnId: string | undefined,
        id: string,
        value?: string,
    ) => {
        if (!tableId || !columnId) return;
        const key = `${tableId}:${columnId}`;
        const existing = writers.get(key) ?? new Map<string, string | undefined>();
        existing.set(id, value);
        writers.set(key, existing);
    };

    for (const action of actions) {
        const config = configOf(action);
        const update = config?.onSubmitActions?.updateColumn;
        addWriter(explicitWriters, action.tableId || config?.trigger?.tableId, update?.columnId, action.id, update?.value);
        if (config?.actionType === 'notification' || !Array.isArray(config?.fields)) continue;
        for (const field of config.fields) {
            if (field?.mode !== 'readonly') {
                addWriter(formWriters, action.tableId, field?.columnId || field?.id, action.id);
            }
        }
    }

    const predecessor = new Map<string, string>();
    for (const action of actions) {
        const trigger = configOf(action)?.trigger;
        const tableId = trigger?.tableId || action.tableId;
        const condition = trigger?.fieldChangedConfig;
        const columnId = condition?.columnId;
        if (trigger?.type !== 'field_changed' || !tableId || !columnId) continue;
        const key = `${tableId}:${columnId}`;
        const explicit = Array.from(explicitWriters.get(key) ?? [])
            .filter(([id, value]) => {
                if (id === action.id) return false;
                if (condition?.operator === 'equals') return String(value ?? '') === String(condition.value ?? '');
                if (condition?.operator === 'equals_any') {
                    return Array.isArray(condition.value) && condition.value.some(candidate => String(candidate ?? '') === String(value ?? ''));
                }
                return true;
            })
            .map(([id]) => id);
        const editable = Array.from(formWriters.get(key)?.keys() ?? []).filter(id => id !== action.id);
        const writers = explicit.length ? explicit : editable;
        if (writers.length === 1) predecessor.set(action.id, writers[0]);
    }

    const ready: number[] = [];
    const enqueue = (index: number) => {
        let child = ready.length;
        while (child > 0) {
            const parent = Math.floor((child - 1) / 2);
            if (ready[parent] <= index) break;
            ready[child] = ready[parent];
            child = parent;
        }
        ready[child] = index;
    };
    const dequeue = () => {
        const first = ready[0];
        const last = ready.pop()!;
        let parent = 0;
        while (parent * 2 + 1 < ready.length) {
            const left = parent * 2 + 1;
            const right = left + 1;
            const child = right < ready.length && ready[right] < ready[left] ? right : left;
            if (ready[child] >= last) break;
            ready[parent] = ready[child];
            parent = child;
        }
        if (ready.length) ready[parent] = last;
        return first;
    };

    const dependents = new Map<string, number[]>();
    fallbackOrder.forEach((action, index) => {
        const source = predecessor.get(action.id);
        if (!source) {
            enqueue(index);
            return;
        }
        const waiting = dependents.get(source) ?? [];
        waiting.push(index);
        dependents.set(source, waiting);
    });

    const ordered: T[] = [];
    const emitted = new Set<number>();
    let fallbackIndex = 0;
    while (ordered.length < fallbackOrder.length) {
        // Break a cycle at the first remaining action in fallback order.
        if (ready.length === 0) {
            while (emitted.has(fallbackIndex)) fallbackIndex++;
            enqueue(fallbackIndex);
        }
        const index = dequeue();
        const next = fallbackOrder[index];
        ordered.push(next);
        emitted.add(index);
        for (const dependent of dependents.get(next.id) ?? []) {
            if (!emitted.has(dependent)) enqueue(dependent);
        }
    }
    return ordered;
}
