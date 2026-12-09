import { onBeforeUnmount, watchEffect } from 'vue';

/**
 * Hält den Titel des Browserfensters auf dem Namen der Extension.
 * Läuft die Extension in ChurchTools eingebettet (iframe, gleiche Domain), wird auch der Titel
 * des äußeren Fensters gesetzt. Überschreibt ChurchTools ihn danach, wird er erneut gesetzt.
 */
export function usePageTitle(title: () => string) {
    const documents = [document];
    try {
        if (window.top && window.top !== window && window.top.document) documents.push(window.top.document);
    } catch {
        // anderer Origin: nur das eigene Dokument
    }
    let current = '';
    const apply = () => {
        for (const doc of documents) if (doc.title !== current) doc.title = current;
    };
    const observers = documents.flatMap(doc => {
        const head = doc.head ?? doc.documentElement;
        if (!head || typeof MutationObserver === 'undefined') return [];
        const observer = new MutationObserver(() => {
            if (current && doc.title !== current) doc.title = current;
        });
        observer.observe(head, { childList: true, subtree: true, characterData: true });
        return [observer];
    });
    watchEffect(() => {
        current = title();
        apply();
    });
    onBeforeUnmount(() => observers.forEach(observer => observer.disconnect()));
}
