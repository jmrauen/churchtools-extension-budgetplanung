<script setup lang="ts">
import { computed, defineEmits, defineProps, ref, watch } from 'vue';
import { ConflictError, deleteDecision, errorMessage, saveDecision, type CurrentUser } from '../api';
import {
    approvedTotal,
    buildDecision,
    centsToInput,
    decisionMatchesPlan,
    formatCents,
    formatDateTime,
    parseEuro,
    planTotal,
    type StoredDecision,
    type StoredPlan,
} from '../domain';

/** Entscheidung des Leitungsteams zu einer eingereichten Planung erfassen (nur Finanz-Team, Übersicht). */
const props = defineProps<{ plan: StoredPlan; decision?: StoredDecision; user: CurrentUser }>();
const emit = defineEmits<{ saved: [decision: StoredDecision]; deleted: [decision: StoredDecision]; reload: [] }>();

type Row = { id: string; label: string; requested: number; amountText: string };
const toRows = (): Row[] => {
    const approved = new Map(props.decision?.positions.map(position => [position.id, position.approved]));
    return props.plan.positions.map(position => ({
        id: position.id,
        label: position.label,
        requested: position.amount,
        amountText: centsToInput(approved.get(position.id) ?? position.amount),
    }));
};
const rows = ref<Row[]>(toRows());
const reason = ref(props.decision?.reason ?? '');
const busy = ref(false);
const confirmDelete = ref(false);
const message = ref<{ kind: 'error' | 'success'; text: string }>();

function reset() {
    rows.value = toRows();
    reason.value = props.decision?.reason ?? '';
    confirmDelete.value = false;
}
// Neuer Stand vom Server (gespeichert, verworfen oder nach einem Konflikt geladen).
watch(() => [props.decision?.updatedAt, props.plan.updatedAt], reset);

// Ein leeres Feld ist keine Entscheidung; „nicht bewilligt“ wird als 0 eingetragen.
const parse = (row: Row) => (row.amountText.trim() ? parseEuro(row.amountText) : null);
const invalid = computed(() => rows.value.filter(row => parse(row) === null).map(row => row.id));
const draft = computed(() =>
    buildDecision(props.plan, new Map(rows.value.map(row => [row.id, parse(row) ?? 0])), reason.value),
);
const requested = computed(() => planTotal(props.plan));
const approved = computed(() => approvedTotal(draft.value));
const stale = computed(() => !!props.decision && !decisionMatchesPlan(props.plan, props.decision));
const dirty = computed(
    () =>
        !props.decision ||
        stale.value ||
        draft.value.reason !== props.decision.reason ||
        JSON.stringify(draft.value.positions.map(position => position.approved)) !==
            JSON.stringify(props.decision.positions.map(position => position.approved)),
);

async function run(action: () => Promise<void>, fallback: string) {
    busy.value = true;
    message.value = undefined;
    try {
        await action();
    } catch (error) {
        if (error instanceof ConflictError) emit('reload');
        message.value = { kind: 'error', text: errorMessage(error, fallback) };
    } finally {
        busy.value = false;
    }
}
const save = () =>
    run(async () => {
        emit('saved', await saveDecision(draft.value, props.decision?.updatedAt, props.user));
        message.value = { kind: 'success', text: 'Entscheidung gespeichert.' };
    }, 'Die Entscheidung konnte nicht gespeichert werden.');
const discard = () =>
    run(async () => {
        await deleteDecision(props.decision!);
        emit('deleted', props.decision!);
    }, 'Die Entscheidung konnte nicht verworfen werden.');
</script>

<template>
    <div class="bp-card bp-decision">
        <div class="bp-section-head">
            <h3>Entscheidung des Leitungsteams</h3>
            <span class="bp-badge" :class="decision ? 'decided' : 'open'">
                {{ !decision ? 'Noch offen' : decision.publishedAt ? 'Veröffentlicht' : 'Nicht veröffentlicht' }}
            </span>
        </div>
        <p class="bp-help">
            <template v-if="decision?.publishedAt">
                Veröffentlicht am {{ formatDateTime(decision.publishedAt) }}. Änderungen sehen die
                Budgetverantwortlichen sofort nach dem Speichern.
            </template>
            <template v-else>
                Der Wunsch bleibt unverändert. Die Budgetverantwortlichen sehen die Entscheidung erst, wenn du sie in
                der Übersicht veröffentlichst.
            </template>
        </p>
        <p v-if="stale" class="bp-alert warning">
            Der Wunsch wurde nach der Entscheidung geändert. Bitte prüfe die Beträge und speichere neu.
        </p>
        <table class="bp-table bp-decision-table">
            <thead>
                <tr>
                    <th>Wofür?</th>
                    <th class="num">Beantragt</th>
                    <th class="num">Bewilligt in €</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in rows" :key="row.id">
                    <td>{{ row.label || 'Ohne Bezeichnung' }}</td>
                    <td class="num">{{ formatCents(row.requested) }}</td>
                    <td class="num bp-decision-input">
                        <input
                            v-model="row.amountText"
                            :aria-label="`${row.label}: bewilligter Betrag in Euro`"
                            :class="{ invalid: invalid.includes(row.id) }"
                            :disabled="busy"
                            inputmode="decimal"
                            @blur="parse(row) !== null && (row.amountText = centsToInput(parse(row)!))"
                        />
                    </td>
                </tr>
                <tr class="bp-kind-total">
                    <td>Summe</td>
                    <td class="num">{{ formatCents(requested) }}</td>
                    <td class="num">
                        {{ formatCents(approved) }}
                        <div v-if="approved !== requested" class="bp-sub">
                            {{ approved > requested ? '+' : '' }}{{ formatCents(approved - requested) }}
                        </div>
                    </td>
                </tr>
            </tbody>
        </table>
        <label class="bp-label">
            Begründung für die Budgetverantwortlichen (optional)
            <textarea v-model="reason" :disabled="busy" rows="2" />
        </label>
        <div class="bp-actions">
            <button class="bp-btn primary" :disabled="busy || !dirty || !!invalid.length" type="button" @click="save">
                {{ decision?.publishedAt ? 'Änderung speichern und zeigen' : 'Entscheidung speichern' }}
            </button>
            <template v-if="decision">
                <button
                    v-if="!confirmDelete"
                    class="bp-btn"
                    :disabled="busy"
                    type="button"
                    @click="confirmDelete = true"
                >
                    Entscheidung verwerfen …
                </button>
                <template v-else>
                    <button class="bp-btn danger" :disabled="busy" type="button" @click="discard">Ja, verwerfen</button>
                    <button class="bp-btn" :disabled="busy" type="button" @click="confirmDelete = false">
                        Abbrechen
                    </button>
                </template>
            </template>
        </div>
        <p v-if="invalid.length" class="bp-alert error">
            Bitte überall einen gültigen Betrag eintragen, z. B. 1.250,00 oder 0 für „nicht bewilligt“.
        </p>
        <p v-if="message" class="bp-alert" :class="message.kind">{{ message.text }}</p>
        <p v-if="decision?.updatedAt" class="bp-muted bp-small">
            Zuletzt gespeichert {{ formatDateTime(decision.updatedAt) }} von {{ decision.updatedByName }}
        </p>
    </div>
</template>
