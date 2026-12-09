<script setup lang="ts">
import { defineEmits, defineProps, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { errorMessage, searchGroups, setCostCenterGroup, type GroupOption } from '../api';
import { latestCostCenter, type BudgetLine } from '../domain';
import Avatar from './Avatar.vue';

const props = defineProps<{ line: BudgetLine }>();
const emit = defineEmits<{ saved: [] }>();

const anchor = ref<HTMLElement>();
const popup = ref<HTMLElement>();
const input = ref<HTMLInputElement>();
const open = ref(false);
const position = ref({ top: 0, left: 0 });
const query = ref('');
const results = ref<GroupOption[]>([]);
const searching = ref(false);
const choice = ref<GroupOption | null>();
const saving = ref(false);
const error = ref('');

const target = () => latestCostCenter(props.line);
const suggestion = () => (props.line.groupId === undefined ? props.line.suggestedGroup : undefined);
const suggestionOption = (): GroupOption | undefined => {
    const group = suggestion();
    return group && { id: group.id, name: group.title, imageUrl: group.imageUrl, color: group.color };
};

/** Vorschlag direkt übernehmen: öffnet das Popup gleich mit der Rückfrage. */
async function applySuggestion() {
    const option = suggestionOption();
    if (!option) return;
    if (open.value) close();
    await toggle();
    choice.value = option;
}

async function toggle() {
    if (open.value) return close();
    const rect = anchor.value?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(320, window.innerWidth - 16);
    position.value = {
        top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 380)),
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    };
    query.value = props.line.groupTitle ?? suggestion()?.title ?? '';
    choice.value = undefined;
    error.value = '';
    open.value = true;
    await nextTick();
    input.value?.select();
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
}
function close() {
    open.value = false;
    document.removeEventListener('mousedown', onOutside);
    document.removeEventListener('keydown', onKey);
}
function onKey(event: KeyboardEvent) {
    if (event.key === 'Escape') close();
}
async function back() {
    choice.value = undefined;
    await nextTick();
    input.value?.focus();
}
function onOutside(event: MouseEvent) {
    const node = event.target as Node;
    if (!popup.value?.contains(node) && !anchor.value?.contains(node)) close();
}
onBeforeUnmount(() => {
    document.removeEventListener('mousedown', onOutside);
    document.removeEventListener('keydown', onKey);
});

// Suche mit kurzer Verzögerung, damit nicht bei jedem Tastendruck angefragt wird.
let timer: ReturnType<typeof setTimeout> | undefined;
let requestId = 0;
watch(query, value => {
    clearTimeout(timer);
    if (!open.value) return;
    if (value.trim().length < 2) {
        results.value = [];
        return;
    }
    timer = setTimeout(async () => {
        const id = ++requestId;
        searching.value = true;
        try {
            const found = await searchGroups(value);
            if (id === requestId) results.value = found;
        } catch (cause) {
            if (id === requestId) error.value = errorMessage(cause, 'Gruppensuche fehlgeschlagen.');
        } finally {
            if (id === requestId) searching.value = false;
        }
    }, 250);
});

async function save() {
    const center = target();
    if (!center || choice.value === undefined) return;
    saving.value = true;
    error.value = '';
    try {
        await setCostCenterGroup(center.costCenterId, choice.value?.id ?? null);
        close();
        emit('saved');
    } catch (cause) {
        error.value = errorMessage(cause, 'Die Gruppe konnte nicht zugeordnet werden.');
    } finally {
        saving.value = false;
    }
}
</script>

<template>
    <span ref="anchor" class="bp-picker-anchor">
        <button
            v-if="suggestion()"
            class="bp-suggest"
            :title="`${suggestion()!.year} war „${suggestion()!.title}“ verknüpft. Klicken, um die Gruppe zu übernehmen.`"
            type="button"
            @click.stop="applySuggestion"
            @keydown.enter.stop
        >
            <Avatar
                :color="suggestion()!.color"
                :image-url="suggestion()!.imageUrl"
                :initials="suggestion()!.initials"
                :label="suggestion()!.title"
                :round="false"
                :size="18"
            />
            <span>Vorschlag {{ suggestion()!.year }}: {{ suggestion()!.title }}</span>
        </button>
        <button
            :aria-expanded="open"
            class="bp-icon-btn bp-edit-group"
            title="Gruppe zuordnen"
            type="button"
            @click.stop="toggle"
            @keydown.enter.stop
        >
            ✎
        </button>
    </span>
    <Teleport to="body">
        <div
            v-if="open"
            ref="popup"
            class="bp-pop bp-picker"
            role="dialog"
            :style="{ top: `${position.top}px`, left: `${position.left}px` }"
            @click.stop
        >
            <span class="bp-pop-label">
                Gruppe für {{ line.number }} {{ line.name }}
                <template v-if="target()"> ({{ target()!.year }})</template>
            </span>

            <template v-if="choice === undefined">
                <input
                    ref="input"
                    v-model="query"
                    class="bp-picker-input"
                    placeholder="Gruppe suchen …"
                    type="search"
                />
                <div class="bp-picker-list">
                    <button
                        v-if="suggestionOption() && !results.some(group => group.id === suggestion()!.id)"
                        class="bp-picker-item"
                        type="button"
                        @click="choice = suggestionOption()"
                    >
                        <Avatar
                            :color="suggestion()!.color"
                            :image-url="suggestion()!.imageUrl"
                            :initials="suggestion()!.initials"
                            :label="suggestion()!.title"
                            :round="false"
                            :size="24"
                        />
                        <span>{{ suggestion()!.title }}</span>
                        <span class="bp-pop-label">Vorschlag {{ suggestion()!.year }}</span>
                    </button>
                    <button class="bp-picker-item" type="button" @click="choice = null">
                        <span class="bp-picker-none">–</span>
                        <span>Keine Gruppe</span>
                    </button>
                    <button
                        v-for="group in results"
                        :key="group.id"
                        class="bp-picker-item"
                        :class="{ current: group.id === line.groupId }"
                        type="button"
                        @click="choice = group"
                    >
                        <Avatar
                            :color="group.color"
                            :image-url="group.imageUrl"
                            :label="group.name"
                            :round="false"
                            :size="24"
                        />
                        <span>{{ group.name }}</span>
                        <span v-if="group.id === line.groupId" class="bp-pop-label">aktuell</span>
                        <span v-else-if="group.id === suggestion()?.id" class="bp-pop-label">
                            Vorschlag {{ suggestion()!.year }}
                        </span>
                    </button>
                    <span v-if="searching" class="bp-pop-label">Suche …</span>
                    <span v-else-if="query.trim().length >= 2 && !results.length" class="bp-pop-label">
                        Keine Gruppe gefunden.
                    </span>
                    <span v-else-if="query.trim().length < 2" class="bp-pop-label">Mindestens 2 Zeichen eingeben.</span>
                </div>
            </template>

            <template v-else>
                <p class="bp-picker-confirm">
                    {{ choice ? `Mit „${choice.name}“ verknüpfen?` : 'Verknüpfung zur Gruppe entfernen?' }}
                    Das ändert die Kostenstelle in den ChurchTools-Finanzen.
                </p>
                <div class="bp-picker-actions">
                    <button class="bp-pop-link" :disabled="saving" type="button" @click="save">
                        {{ saving ? 'Speichere …' : 'Ja, speichern' }}
                    </button>
                    <button class="bp-picker-cancel" :disabled="saving" type="button" @click="back">Zurück</button>
                </div>
            </template>
            <span v-if="error" class="bp-picker-error">{{ error }}</span>
        </div>
    </Teleport>
</template>
