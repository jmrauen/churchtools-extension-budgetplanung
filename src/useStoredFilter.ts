import { ref, watch } from 'vue';
import { defaultFilter, type LineFilter } from './domain';

/** Filter je Ansicht im Browser merken (reine Komfortfunktion, Fehler werden ignoriert). */
export function useStoredFilter(name: string) {
    const key = `budgetplanung:filter:${name}`;
    let initial = defaultFilter();
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (saved && typeof saved === 'object') initial = { ...initial, ...(saved as Partial<LineFilter>) };
    } catch {
        // ignorieren
    }
    const filter = ref<LineFilter>(initial);
    watch(filter, value => {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // ignorieren
        }
    });
    return filter;
}
