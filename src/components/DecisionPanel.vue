<script setup lang="ts">
import { computed, defineProps, ref } from 'vue';
import { approveAsRequested, errorMessage, type CurrentUser } from '../api';
import {
    activeDecision,
    decisionMatchesPlan,
    planKey,
    type BudgetLine,
    type StoredDecision,
    type StoredPlan,
} from '../domain';

/** Entscheidungen gesammelt bewilligen. `lines`: alle zu planenden Kostenstellen, ungefiltert. */
const props = defineProps<{
    lines: BudgetLine[];
    plans: Map<string, StoredPlan>;
    decisions: Map<string, StoredDecision>;
    user: CurrentUser;
    year: number;
    /** Prop statt Event: Vue verwirft Events, wenn während des Speicherns die Ansicht gewechselt wurde. */
    onDecided?: (decisions: StoredDecision[]) => void;
}>();

const submitted = computed(() =>
    props.lines.flatMap(line => {
        const key = planKey(props.year, line.number);
        const plan = props.plans.get(key);
        if (plan?.status !== 'submitted') return [];
        const decision = activeDecision(plan, props.decisions.get(key));
        return [{ key, decision, stale: !!decision && !decisionMatchesPlan(plan, decision) }];
    }),
);
const undecided = computed(() => submitted.value.filter(item => !item.decision));
const stale = computed(() => submitted.value.filter(item => item.stale));

const confirming = ref(false);
const busy = ref(false);
const done = ref(0);
const message = ref<{ kind: 'success' | 'error'; text: string }>();

async function run() {
    const keys = undecided.value.map(item => item.key);
    busy.value = true;
    done.value = 0;
    message.value = undefined;
    try {
        const { changed, failed } = await approveAsRequested(keys, props.user, count => (done.value = count));
        if (changed.length) props.onDecided?.(changed);
        const text = `${changed.length} von ${keys.length} wie beantragt bewilligt.`;
        if (failed.length) message.value = { kind: 'error', text: `${text} Fehler: ${failed.join(' · ')}` };
        else if (changed.length < keys.length)
            message.value = {
                kind: 'error',
                text: `${text} Die übrigen wurden inzwischen geändert. Bitte lade die Seite neu.`,
            };
        else message.value = { kind: 'success', text };
    } catch (cause) {
        message.value = { kind: 'error', text: errorMessage(cause, 'Das hat nicht geklappt.') };
    } finally {
        busy.value = false;
        confirming.value = false;
    }
}
</script>

<template>
    <div v-if="submitted.length" class="bp-import">
        <div>
            <strong>Entscheidungen des Leitungsteams</strong>
            <p class="bp-muted bp-small">
                {{ submitted.length - undecided.length }} von {{ submitted.length }} eingereichten Planungen
                entschieden. Zum Anpassen eine Kostenstelle öffnen. Gespeicherte Entscheidungen sehen die
                Budgetverantwortlichen sofort; per E-Mail informieren kannst du sie unter „Verantwortliche“.
            </p>
            <p v-if="stale.length" class="bp-small warning-text">
                Bei {{ stale.length }} wurde der Wunsch nach der Entscheidung geändert. Bitte dort neu speichern.
            </p>
        </div>
        <div v-if="undecided.length" class="bp-import-actions">
            <button v-if="!confirming" class="bp-btn" type="button" @click="confirming = true">
                Übrige {{ undecided.length }} wie beantragt bewilligen …
            </button>
            <template v-else>
                <span class="bp-small">
                    {{ undecided.length }} Planungen ohne Entscheidung unverändert bewilligen? Die
                    Budgetverantwortlichen sehen das sofort.
                </span>
                <button class="bp-btn primary" :disabled="busy" type="button" @click="run">
                    {{ busy ? `Speichere … ${done}` : 'Ja, bewilligen' }}
                </button>
                <button class="bp-btn" :disabled="busy" type="button" @click="confirming = false">Abbrechen</button>
            </template>
        </div>
        <p v-if="message" class="bp-alert" :class="message.kind">{{ message.text }}</p>
    </div>
</template>
