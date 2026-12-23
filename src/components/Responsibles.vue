<script setup lang="ts">
import { computed, defineProps, onMounted, ref } from 'vue';
import { errorMessage, loadBudgetResponsibles } from '../api';
import {
    collectResponsibles,
    type BudgetLine,
    type PersonInfo,
    type ResponsiblePerson,
    type StoredDecision,
    type StoredPlan,
} from '../domain';
import Avatar from './Avatar.vue';
import CostCenterLabel from './CostCenterLabel.vue';
import MailComposer from './MailComposer.vue';

/** `lines`: nur die zu planenden Kostenstellen. */
const props = defineProps<{
    lines: BudgetLine[];
    plans: Map<string, StoredPlan>;
    decisions: Map<string, StoredDecision>;
    year: number;
}>();

const loading = ref(true);
const error = ref('');
const groupPersons = ref(new Map<number, number[]>());
const persons = ref(new Map<number, PersonInfo>());
const withoutAccess = ref<number[]>([]);
const groupsWithoutField = ref<number[]>([]);

/** `silent`: im Hintergrund aktualisieren, ohne die Ansicht durch den Ladezustand zu ersetzen. */
async function load(silent = false) {
    if (!silent) loading.value = true;
    error.value = '';
    try {
        const groupIds = props.lines.flatMap(line => (line.groupId === undefined ? [] : [line.groupId]));
        const result = await loadBudgetResponsibles(groupIds);
        groupPersons.value = result.groupPersons;
        persons.value = result.persons;
        withoutAccess.value = result.withoutAccess;
        groupsWithoutField.value = result.groupsWithoutField;
    } catch (cause) {
        error.value = errorMessage(cause, 'Die Budgetverantwortlichen konnten nicht geladen werden.');
    } finally {
        loading.value = false;
    }
}
onMounted(() => load());

const withoutAccessNames = computed(() =>
    withoutAccess.value
        .map(id => persons.value.get(id))
        .filter((person): person is PersonInfo => !!person)
        .map(person => `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim())
        .sort((a, b) => a.localeCompare(b, 'de')),
);
const showWithoutAccess = ref(false);
const showWithoutField = ref(false);
const groupsWithoutFieldNames = computed(() => {
    const titles = new Map(props.lines.map(line => [line.groupId, line.groupTitle ?? `Gruppe ${line.groupId}`]));
    return groupsWithoutField.value
        .map(id => titles.get(id) ?? `Gruppe ${id}`)
        .sort((a, b) => a.localeCompare(b, 'de'));
});

const people = computed(() =>
    collectResponsibles(props.lines, groupPersons.value, persons.value, props.plans, props.year, props.decisions),
);

type StateFilter = 'all' | 'pending' | 'done' | 'noEmail';
const search = ref('');
const state = ref<StateFilter>('all');
const pending = (person: ResponsiblePerson) => person.openCount + person.draftCount > 0;

const visible = computed(() => {
    const query = search.value.trim().toLowerCase();
    return people.value.filter(person => {
        if (state.value === 'pending' && !pending(person)) return false;
        if (state.value === 'done' && pending(person)) return false;
        if (state.value === 'noEmail' && person.email) return false;
        if (!query) return true;
        return [
            person.name,
            person.email,
            ...person.groups,
            ...person.costCenters.map(c => `${c.number} ${c.name}`),
        ].some(text => text.toLowerCase().includes(query));
    });
});

const selected = ref(new Set<number>());
const selectable = computed(() => visible.value.filter(person => person.email));
const allSelected = computed(
    () => selectable.value.length > 0 && selectable.value.every(person => selected.value.has(person.id)),
);
function toggle(id: number) {
    const next = new Set(selected.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected.value = next;
}
function toggleAll() {
    const next = new Set(selected.value);
    for (const person of selectable.value) {
        if (allSelected.value) next.delete(person.id);
        else next.add(person.id);
    }
    selected.value = next;
}
const recipients = computed(() => people.value.filter(person => selected.value.has(person.id)));
const composing = ref(false);

const decidedCount = (person: ResponsiblePerson) => person.costCenters.filter(center => center.decision).length;
const statusText = { open: 'Offen', draft: 'Entwurf', submitted: 'Eingereicht' } as const;
</script>

<template>
    <div>
        <div class="bp-card">
            <div class="bp-section-head">
                <div>
                    <h2>Budgetverantwortliche</h2>
                    <p class="bp-muted">
                        Mitglieder einer Gruppe, die mit einer zu planenden Kostenstelle verknüpft ist, mit Haken beim
                        Gruppenmitgliedsfeld „Budgetverantwortung“, die die Budgetplanung öffnen dürfen („Budgetplanung“
                        sehen).
                    </p>
                </div>
                <button
                    class="bp-btn primary"
                    :disabled="!recipients.length || composing"
                    type="button"
                    @click="composing = true"
                >
                    E-Mail an Auswahl ({{ recipients.length }})
                </button>
            </div>

            <div v-if="loading" class="bp-center bp-muted">Lade Budgetverantwortliche …</div>
            <div v-else-if="error" class="bp-alert error">
                {{ error }}
                <button class="bp-btn" type="button" @click="load()">Erneut versuchen</button>
            </div>

            <template v-else>
                <p v-if="withoutAccessNames.length" class="bp-alert info">
                    <span>
                        {{ withoutAccessNames.length }}
                        {{ withoutAccessNames.length === 1 ? 'Person hat' : 'Personen haben' }} „Budgetverantwortung“,
                        {{ withoutAccessNames.length === 1 ? 'darf' : 'dürfen' }} die Budgetplanung aber nicht öffnen
                        und {{ withoutAccessNames.length === 1 ? 'wird' : 'werden' }} deshalb nicht angezeigt.
                        <template v-if="showWithoutAccess">{{ withoutAccessNames.join(', ') }}</template>
                    </span>
                    <button class="bp-link-btn" type="button" @click="showWithoutAccess = !showWithoutAccess">
                        {{ showWithoutAccess ? 'Ausblenden' : 'Namen zeigen' }}
                    </button>
                </p>
                <p v-if="groupsWithoutFieldNames.length" class="bp-alert warning">
                    <span>
                        {{ groupsWithoutFieldNames.length }} verknüpfte
                        {{ groupsWithoutFieldNames.length === 1 ? 'Gruppe hat' : 'Gruppen haben' }} kein
                        Gruppenmitgliedsfeld „Budgetverantwortung“. Dort gibt es daher keine Budgetverantwortlichen.
                        Einrichten kannst du das in der Übersicht („Feld anlegen“).
                        <template v-if="showWithoutField">{{ groupsWithoutFieldNames.join(', ') }}</template>
                    </span>
                    <span class="bp-alert-actions">
                        <button class="bp-link-btn" type="button" @click="showWithoutField = !showWithoutField">
                            {{ showWithoutField ? 'Ausblenden' : 'Gruppen zeigen' }}
                        </button>
                    </span>
                </p>
                <MailComposer v-if="composing" :recipients="recipients" :year="year" @close="composing = false" />

                <div class="bp-filters bp-filters-people">
                    <input
                        v-model="search"
                        aria-label="Suchen"
                        placeholder="Name, Gruppe oder Kostenstelle …"
                        type="search"
                    />
                    <select v-model="state" aria-label="Stand der Planung">
                        <option value="all">Alle Personen</option>
                        <option value="pending">Noch nicht alles eingereicht</option>
                        <option value="done">Alles eingereicht</option>
                        <option value="noEmail">Ohne E-Mail-Adresse</option>
                    </select>
                </div>
                <p class="bp-filter-info bp-muted bp-small">
                    {{ visible.length }} von {{ people.length }} Personen · {{ selected.size }} ausgewählt
                    <button v-if="selected.size" class="bp-link-btn" type="button" @click="selected = new Set()">
                        Auswahl aufheben
                    </button>
                </p>

                <div class="bp-scroll">
                    <table class="bp-table bp-cards bp-cards-people">
                        <thead>
                            <tr>
                                <th class="bp-center-cell">
                                    <input
                                        aria-label="Alle sichtbaren auswählen"
                                        :checked="allSelected"
                                        :disabled="!selectable.length"
                                        type="checkbox"
                                        @change="toggleAll"
                                    />
                                </th>
                                <th>Person</th>
                                <th>Kostenstellen</th>
                                <th>Stand {{ year }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="person in visible" :key="person.id">
                                <td class="bp-center-cell">
                                    <input
                                        :aria-label="`${person.name} auswählen`"
                                        :checked="selected.has(person.id)"
                                        :disabled="!person.email"
                                        type="checkbox"
                                        @change="toggle(person.id)"
                                    />
                                </td>
                                <td>
                                    <div class="bp-person">
                                        <Avatar :image-url="person.imageUrl" :label="person.name" :size="34" />
                                        <div>
                                            <strong>{{ person.name }}</strong>
                                            <div class="bp-small" :class="person.email ? 'bp-muted' : 'negative'">
                                                {{ person.email || 'keine E-Mail-Adresse' }}
                                            </div>
                                        </div>
                                    </div>
                                </td>
                                <td>
                                    <div class="bp-chips">
                                        <span
                                            v-for="center in person.costCenters"
                                            :key="center.number"
                                            class="bp-chip"
                                            :class="center.status"
                                            :title="statusText[center.status]"
                                        >
                                            <CostCenterLabel
                                                :group-color="center.groupColor"
                                                :group-id="center.groupId"
                                                :group-image-url="center.groupImageUrl"
                                                :group-initials="center.groupInitials"
                                                :group-title="center.groupTitle"
                                                :name="center.name"
                                                :number="center.number"
                                            />
                                        </span>
                                    </div>
                                </td>
                                <td class="bp-small">
                                    <span v-if="person.submittedCount" class="bp-badge submitted"
                                        >{{ person.submittedCount }} eingereicht</span
                                    >
                                    <span v-if="person.draftCount" class="bp-badge draft"
                                        >{{ person.draftCount }} Entwurf</span
                                    >
                                    <span v-if="person.openCount" class="bp-badge open"
                                        >{{ person.openCount }} offen</span
                                    >
                                    <span v-if="decidedCount(person)" class="bp-badge decided"
                                        >{{ decidedCount(person) }} entschieden</span
                                    >
                                </td>
                            </tr>
                            <tr v-if="!visible.length">
                                <td class="bp-muted bp-center" colspan="4">Keine Personen gefunden.</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </template>
        </div>
    </div>
</template>
