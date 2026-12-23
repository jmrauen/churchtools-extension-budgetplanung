<script setup lang="ts">
import { computed, defineEmits, defineProps, ref } from 'vue';
import { approveAsRequested, errorMessage, publishDecisions, type BulkResult, type CurrentUser } from '../api';
import {
    activeDecision,
    decisionMatchesPlan,
    planKey,
    type BudgetLine,
    type StoredDecision,
    type StoredPlan,
} from '../domain';

/** Entscheidungen gesammelt bewilligen und veröffentlichen. `lines`: alle zu planenden Kostenstellen, ungefiltert. */
const props = defineProps<{
    lines: BudgetLine[];
    plans: Map<string, StoredPlan>;
    decisions: Map<string, StoredDecision>;
    user: CurrentUser;
    year: number;
}>();
const emit = defineEmits<{ decided: [decisions: StoredDecision[]] }>();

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
const publishable = computed(() =>
    submitted.value.filter(item => item.decision && !item.decision.publishedAt && !item.stale),
);
const published = computed(() => submitted.value.filter(item => item.decision?.publishedAt));

const confirming = ref<'approve' | 'publish'>();
const busy = ref(false);
const done = ref(0);
const message = ref<{ kind: 'success' | 'error'; text: string }>();

async function run() {
    const approving = confirming.value === 'approve';
    const keys = (approving ? undecided : publishable).value.map(item => item.key);
    busy.value = true;
    done.value = 0;
    message.value = undefined;
    try {
        const action = approving ? approveAsRequested : publishDecisions;
        const { changed, failed }: BulkResult = await action(keys, props.user, count => (done.value = count));
        if (changed.length) emit('decided', changed);
        const text = `${changed.length} von ${keys.length} ${approving ? 'wie beantragt bewilligt' : 'veröffentlicht'}.`;
        if (failed.length) message.value = { kind: 'error', text: `${text} Fehler: ${failed.join(' · ')}` };
        else if (changed.length < keys.length)
            message.value = {
                kind: 'error',
                text: `${text} Die übrigen wurden inzwischen geändert. Bitte lade die Seite neu.`,
            };
        else
            message.value = {
                kind: 'success',
                text: approving
                    ? text
                    : `${text} Benachrichtigen kannst du die Budgetverantwortlichen unter „Verantwortliche“ per E-Mail.`,
            };
    } catch (cause) {
        message.value = { kind: 'error', text: errorMessage(cause, 'Das hat nicht geklappt.') };
    } finally {
        busy.value = false;
        confirming.value = undefined;
    }
}
</script>

<template>
    <div v-if="submitted.length" class="bp-import">
        <div>
            <strong>Entscheidungen des Leitungsteams</strong>
            <p class="bp-muted bp-small">
                {{ submitted.length - undecided.length }} von {{ submitted.length }} eingereichten Planungen
                entschieden, {{ published.length }} veröffentlicht. Zum Anpassen eine Kostenstelle öffnen.
            </p>
            <p v-if="stale.length" class="bp-small warning-text">
                Bei {{ stale.length }} wurde der Wunsch nach der Entscheidung geändert. Bitte dort neu speichern.
            </p>
        </div>
        <div class="bp-import-actions">
            <template v-if="!confirming">
                <button v-if="undecided.length" class="bp-btn" type="button" @click="confirming = 'approve'">
                    Übrige {{ undecided.length }} wie beantragt bewilligen …
                </button>
                <button v-if="publishable.length" class="bp-btn primary" type="button" @click="confirming = 'publish'">
                    {{ publishable.length }} veröffentlichen …
                </button>
            </template>
            <template v-else>
                <span class="bp-small">
                    {{
                        confirming === 'approve'
                            ? `${undecided.length} Planungen ohne Entscheidung unverändert bewilligen?`
                            : `${publishable.length} Entscheidungen für die Budgetverantwortlichen sichtbar machen?` +
                              (undecided.length ? ` ${undecided.length} sind noch offen.` : '')
                    }}
                </span>
                <button class="bp-btn primary" :disabled="busy" type="button" @click="run">
                    {{
                        busy
                            ? `Speichere … ${done}`
                            : confirming === 'approve'
                              ? 'Ja, bewilligen'
                              : 'Ja, veröffentlichen'
                    }}
                </button>
                <button class="bp-btn" :disabled="busy" type="button" @click="confirming = undefined">Abbrechen</button>
            </template>
        </div>
        <p v-if="message" class="bp-alert" :class="message.kind">{{ message.text }}</p>
    </div>
</template>
