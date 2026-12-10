<script setup lang="ts">
import { computed, defineEmits, defineProps, onMounted, ref } from 'vue';
import { createBudgetField, errorMessage, loadGroupRoles, setBudgetResponsibility } from '../api';
import { isBudgetResponsible, sortMembersForSelection, type GroupMembership, type GroupRole } from '../domain';
import Avatar from './Avatar.vue';

/**
 * Budgetverantwortung für eine Gruppe einrichten: Feld anlegen (falls nötig) und Personen auswählen.
 * `fieldId`: vorhandenes Feld „Budgetverantwortung“ der Gruppe, sonst undefined.
 */
const props = defineProps<{
    groupId: number;
    groupTitle: string;
    members: GroupMembership[];
    fieldId?: number;
    /** Feld anlegen nur mit dem globalen Recht „Personen administrieren“ oder „Gruppen administrieren“. */
    canCreateField?: boolean;
}>();
const emit = defineEmits<{ changed: []; saved: [] }>();

const roles = ref<GroupRole[]>([]);
const rolesLoading = ref(true);
const selection = ref(new Set(props.members.filter(isBudgetResponsible).map(member => member.personId)));
const createdFieldId = ref<number>();
const busy = ref(false);
const confirmCreate = ref(false);
const message = ref<{ kind: 'error' | 'success'; text: string }>();

const fieldId = computed(() => props.fieldId ?? createdFieldId.value);
const sorted = computed(() => sortMembersForSelection(props.members, roles.value));
const leaders = computed(() => sorted.value.filter(member => member.isLeader));
const others = computed(() => sorted.value.filter(member => !member.isLeader));
const changes = computed(() =>
    sorted.value.filter(member => member.responsible !== selection.value.has(member.personId)),
);

onMounted(async () => {
    try {
        roles.value = await loadGroupRoles(props.groupId);
    } catch (error) {
        message.value = {
            kind: 'error',
            text: errorMessage(error, 'Die Rollen der Gruppe konnten nicht geladen werden.'),
        };
    } finally {
        rolesLoading.value = false;
    }
});

function toggle(personId: number) {
    const next = new Set(selection.value);
    if (next.has(personId)) next.delete(personId);
    else next.add(personId);
    selection.value = next;
}

async function createField() {
    if (!props.canCreateField) return;
    busy.value = true;
    message.value = undefined;
    try {
        createdFieldId.value = await createBudgetField(props.groupId);
        confirmCreate.value = false;
        message.value = {
            kind: 'success',
            text: 'Feld „Budgetverantwortung“ angelegt. Wähle jetzt aus, wer Budgetverantwortung bekommt.',
        };
        emit('changed');
    } catch (error) {
        message.value = { kind: 'error', text: errorMessage(error, 'Das Feld konnte nicht angelegt werden.') };
    } finally {
        busy.value = false;
    }
}

async function save() {
    const field = fieldId.value;
    if (field === undefined) return;
    busy.value = true;
    message.value = undefined;
    const failed: string[] = [];
    for (const member of changes.value) {
        try {
            await setBudgetResponsibility(props.groupId, member.personId, field, selection.value.has(member.personId));
        } catch (error) {
            failed.push(`${member.name}: ${errorMessage(error, 'fehlgeschlagen')}`);
        }
    }
    busy.value = false;
    emit('changed');
    if (failed.length) message.value = { kind: 'error', text: failed.join(' · ') };
    else emit('saved');
}
</script>

<template>
    <div class="bp-setup">
        <!-- Schritt 1: Feld anlegen -->
        <div v-if="fieldId === undefined" class="bp-setup-step">
            <p>
                <strong>1. Feld anlegen</strong><br />
                In „{{ groupTitle }}“ gibt es das Mitgliedsfeld „Budgetverantwortung“ noch nicht. Es wird als Checkbox
                angelegt (Sicherheitsstufe 3, nicht im Anmeldeformular).
            </p>
            <p v-if="!canCreateField" class="bp-alert info bp-small">
                Anlegen darf das Feld nur, wer das globale Recht „Personen administrieren“ oder „Gruppen administrieren“
                hat.
            </p>
            <div v-else class="bp-actions">
                <button v-if="!confirmCreate" class="bp-btn primary" type="button" @click="confirmCreate = true">
                    Feld anlegen …
                </button>
                <template v-else>
                    <span class="bp-small">Feld in „{{ groupTitle }}“ anlegen?</span>
                    <button class="bp-btn primary" :disabled="busy" type="button" @click="createField">
                        Ja, anlegen
                    </button>
                    <button class="bp-btn" :disabled="busy" type="button" @click="confirmCreate = false">
                        Abbrechen
                    </button>
                </template>
            </div>
        </div>

        <!-- Schritt 2: Verantwortliche auswählen -->
        <div class="bp-setup-step" :class="{ disabled: fieldId === undefined }">
            <p>
                <strong>{{ fieldId === undefined ? '2. ' : '' }}Wer hat Budgetverantwortung?</strong>
            </p>
            <p v-if="rolesLoading" class="bp-muted">Lade Rollen …</p>
            <p v-else-if="!sorted.length" class="bp-muted">Die Gruppe hat keine Mitglieder.</p>
            <template v-else>
                <p v-if="!leaders.length" class="bp-muted bp-small">
                    Diese Gruppe hat keine Leiter. Wähle unten aus den Mitgliedern.
                </p>
                <div class="bp-member-list">
                    <label v-for="member in leaders" :key="member.personId" class="bp-check">
                        <input
                            :checked="selection.has(member.personId)"
                            :disabled="fieldId === undefined || busy"
                            type="checkbox"
                            @change="toggle(member.personId)"
                        />
                        <Avatar :image-url="member.imageUrl" :label="member.name" :size="22" />
                        {{ member.name }}
                        <span class="bp-badge submitted">{{ member.roleName ?? 'Leiter' }}</span>
                    </label>
                </div>
                <details v-if="others.length" class="bp-more-members" :open="!leaders.length">
                    <summary>Weitere Mitglieder ({{ others.length }})</summary>
                    <div class="bp-member-list">
                        <label v-for="member in others" :key="member.personId" class="bp-check">
                            <input
                                :checked="selection.has(member.personId)"
                                :disabled="fieldId === undefined || busy"
                                type="checkbox"
                                @change="toggle(member.personId)"
                            />
                            <Avatar :image-url="member.imageUrl" :label="member.name" :size="22" />
                            {{ member.name }}
                            <span v-if="member.roleName" class="bp-muted bp-small">{{ member.roleName }}</span>
                        </label>
                    </div>
                </details>
            </template>
            <div class="bp-actions">
                <span class="bp-spacer" />
                <button
                    class="bp-btn primary"
                    :disabled="fieldId === undefined || busy || !changes.length"
                    type="button"
                    @click="save"
                >
                    {{ busy ? 'Speichere …' : `Speichern${changes.length ? ` (${changes.length} Änderungen)` : ''}` }}
                </button>
            </div>
        </div>
        <p v-if="message" class="bp-alert" :class="message.kind">{{ message.text }}</p>
    </div>
</template>
