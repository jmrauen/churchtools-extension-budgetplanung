<script setup lang="ts">
import { computed, defineEmits, defineProps, ref, watch } from 'vue';
import { addNote, ConflictError, deleteNote, errorMessage, groupUrl, savePlan, type CurrentUser } from '../api';
import {
    budgetForYear,
    centsToInput,
    emptyPlan,
    formatCents,
    formatDateTime,
    newId,
    parseEuro,
    percentChange,
    planTotal,
    referenceBudget,
    type BudgetLine,
    type Plan,
    type PlanStatus,
    type StoredDecision,
    type StoredPlan,
} from '../domain';
import Avatar from './Avatar.vue';
import Confetti from './Confetti.vue';
import DecisionEditor from './DecisionEditor.vue';
import DecisionResult from './DecisionResult.vue';
import DeletePlanButton from './DeletePlanButton.vue';
import GroupPicker from './GroupPicker.vue';

const props = defineProps<{
    line: BudgetLine;
    year: number;
    plan?: StoredPlan;
    decision?: StoredDecision;
    user: CurrentUser;
    admin: boolean;
    readonly: boolean;
    toPlan: boolean;
    /** Schalter „zu planen" anzeigen (nur in der Übersicht des Finanz-Teams). */
    manageScope?: boolean;
    canEditGroups?: boolean;
    /** Nächste noch nicht eingereichte Kostenstelle (nur in „Meine Kostenstellen“). */
    nextLine?: BudgetLine;
    /** Prop statt Event: Vue verwirft Events, wenn während des Speicherns die Ansicht gewechselt wurde. */
    onSaved?: (plan: StoredPlan) => void;
    onDeleted?: (plan: StoredPlan) => void;
    onDecided?: (decisions: StoredDecision[]) => void;
    onUndecided?: (decision: StoredDecision) => void;
}>();
const emit = defineEmits<{
    reload: [];
    toggleScope: [number: string, toPlan: boolean];
    groupChanged: [];
    next: [];
}>();

type Row = { id: string; label: string; amountText: string; comment: string };

const toRows = (plan?: Plan): Row[] =>
    (plan?.positions ?? []).map(position => ({
        id: position.id,
        label: position.label,
        amountText: centsToInput(position.amount),
        comment: position.comment ?? '',
    }));

const emptyRow = (): Row => ({ id: newId(), label: '', amountText: '', comment: '' });
// Eingereichte Wünsche ändert nur das Finanz-Team in der Übersicht, bewusst freigeschaltet und nur ohne Entscheidung.
const editingRequest = ref(false);
const canUnlock = computed(
    () =>
        !props.readonly && props.admin && !!props.manageScope && props.plan?.status === 'submitted' && !props.decision,
);
const canEdit = () =>
    !props.readonly && (props.plan?.status !== 'submitted' || (canUnlock.value && editingRequest.value));
function cancelRequestEdit() {
    editingRequest.value = false;
    rows.value = initialRows(props.plan);
}
// Ohne Positionen gleich eine leere Zeile zeigen, damit klar ist, wo man etwas einträgt.
const initialRows = (plan?: Plan) => {
    const list = toRows(plan);
    return list.length || !canEdit() ? list : [emptyRow()];
};
const rows = ref<Row[]>(initialRows(props.plan));
const baseUpdatedAt = ref(props.plan?.updatedAt);
const saving = ref(false);
const message = ref<{ kind: 'error' | 'success'; text: string }>();
const noteText = ref('');
// Dankeschön direkt nach dem Einreichen.
const thanks = ref(false);
const confetti = ref<InstanceType<typeof Confetti>>();
const noteBusy = ref(false);

// Neuer Serverstand (z. B. nach einem Konflikt): Bearbeitungsbasis und Positionen übernehmen.
watch(
    () => props.plan?.updatedAt,
    updatedAt => {
        if (updatedAt === baseUpdatedAt.value) return;
        baseUpdatedAt.value = updatedAt;
        rows.value = initialRows(props.plan);
    },
);

const reference = computed(() => referenceBudget(props.line, props.year));
const refYear = computed(() => reference.value?.year ?? props.year - 1);
const current = computed(() => budgetForYear(props.line, props.year));
const history = computed(() => props.line.history.filter(entry => entry.year < props.year).slice(0, 6));
const notes = computed(() => props.plan?.notes ?? []);
const status = computed<PlanStatus>(() => props.plan?.status ?? 'draft');

const invalidRows = computed(() => rows.value.filter(row => parseEuro(row.amountText) === null).map(row => row.id));
const total = computed(() =>
    planTotal({
        positions: rows.value.map(row => ({ id: row.id, label: row.label, amount: parseEuro(row.amountText) ?? 0 })),
    }),
);
const hasAmounts = computed(() => rows.value.some(row => (parseEuro(row.amountText) ?? 0) !== 0));
const filled = (list: Row[]) => list.filter(row => row.label.trim() || row.amountText.trim() || row.comment.trim());
const dirty = computed(() => JSON.stringify(filled(toRows(props.plan))) !== JSON.stringify(filled(rows.value)));
const locked = computed(() => !canEdit());
const showResult = computed(() => !!props.plan && !!props.decision && !props.manageScope);

const difference = computed(() => (reference.value?.budget != null ? total.value - reference.value.budget : null));
const bigChange = computed(
    () => !!reference.value?.budget && Math.abs(total.value - reference.value.budget) / reference.value.budget > 0.1,
);
const ratio = (entry: { budget: number | null; spent: number | null }) =>
    entry.budget && entry.spent != null ? entry.spent / entry.budget : null;

function addRow() {
    rows.value.push(emptyRow());
}
function removeRow(id: string) {
    rows.value = rows.value.filter(row => row.id !== id);
    if (!rows.value.length) rows.value = [emptyRow()];
}
function takeOverReference() {
    if (!reference.value?.budget) return;
    // Leere Zeilen ersetzen statt eine weitere anzuhängen.
    rows.value = filled(rows.value);
    rows.value.push({
        id: newId(),
        label: `Laufende Ausgaben (wie ${refYear.value})`,
        amountText: centsToInput(reference.value.budget),
        comment: '',
    });
}

function buildPlan(nextStatus: PlanStatus): Plan {
    return {
        ...(props.plan ?? emptyPlan(props.line, props.year)),
        costCenterName: props.line.name,
        groupId: props.line.groupId,
        status: nextStatus,
        positions: rows.value
            .filter(row => row.label.trim() || parseEuro(row.amountText))
            .map(row => ({
                id: row.id,
                label: row.label.trim(),
                amount: parseEuro(row.amountText) ?? 0,
                comment: row.comment.trim() || undefined,
            })),
    };
}

async function save(nextStatus: PlanStatus = status.value) {
    if (invalidRows.value.length) {
        message.value = { kind: 'error', text: 'Bitte gültige Beträge eingeben, z. B. 1.250,00.' };
        return;
    }
    saving.value = true;
    message.value = undefined;
    const firstSubmit = nextStatus === 'submitted' && status.value !== 'submitted';
    try {
        const saved = await savePlan(buildPlan(nextStatus), baseUpdatedAt.value, props.user);
        baseUpdatedAt.value = saved.updatedAt;
        editingRequest.value = false;
        rows.value = initialRows(saved);
        props.onSaved?.(saved);
        if (firstSubmit) {
            thanks.value = true;
            confetti.value?.burst();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            thanks.value = false;
            message.value = { kind: 'success', text: 'Planung gespeichert.' };
        }
    } catch (error) {
        if (error instanceof ConflictError) emit('reload');
        message.value = { kind: 'error', text: errorMessage(error, 'Speichern fehlgeschlagen.') };
    } finally {
        saving.value = false;
    }
}

async function submitNote() {
    if (!noteText.value.trim()) return;
    noteBusy.value = true;
    message.value = undefined;
    try {
        const saved = await addNote(props.plan ?? emptyPlan(props.line, props.year), noteText.value, props.user);
        if (!props.plan) baseUpdatedAt.value = saved.updatedAt;
        noteText.value = '';
        props.onSaved?.(saved);
    } catch (error) {
        message.value = { kind: 'error', text: errorMessage(error, 'Notiz konnte nicht gespeichert werden.') };
    } finally {
        noteBusy.value = false;
    }
}

async function removeNote(noteId: string) {
    if (!props.plan) return;
    noteBusy.value = true;
    try {
        const saved = await deleteNote(props.plan, noteId);
        props.onSaved?.(saved);
    } catch (error) {
        message.value = { kind: 'error', text: errorMessage(error, 'Notiz konnte nicht gelöscht werden.') };
    } finally {
        noteBusy.value = false;
    }
}
</script>

<template>
    <section class="bp-detail">
        <!-- Kopf: worum geht es? -->
        <div class="bp-card">
            <div class="bp-detail-head">
                <div class="bp-detail-title">
                    <Avatar
                        :color="line.groupColor"
                        :image-url="line.groupImageUrl"
                        :initials="line.groupInitials"
                        :label="line.groupTitle ?? line.name"
                        :round="false"
                        :size="48"
                    />
                    <div>
                        <h2>
                            <span class="bp-number">{{ line.number }}</span> {{ line.name }}
                        </h2>
                        <p>
                            <a
                                v-if="line.groupId !== undefined"
                                class="bp-group-link"
                                :href="groupUrl(line.groupId)"
                                rel="noopener"
                                target="_blank"
                                title="Gruppe in ChurchTools öffnen"
                            >
                                {{ line.groupTitle ?? `Gruppe ${line.groupId}` }} ↗
                            </a>
                            <span v-else class="bp-muted">Keine Gruppe verknüpft</span>
                            <GroupPicker
                                v-if="manageScope && canEditGroups"
                                :line="line"
                                @saved="emit('groupChanged')"
                            />
                        </p>
                    </div>
                </div>
                <span v-if="showResult" class="bp-badge decided">Entschieden</span>
                <span v-else class="bp-badge" :class="plan ? plan.status : 'open'">
                    {{ !plan ? 'Offen' : plan.status === 'submitted' ? 'Eingereicht' : 'Entwurf' }}
                </span>
            </div>
            <p v-if="reference?.budget != null" class="bp-lead">
                Zum Vergleich: {{ refYear }} standen <strong>{{ formatCents(reference.budget) }}</strong> zur Verfügung,
                ausgegeben wurden bisher <strong>{{ formatCents(reference.spent) }}</strong
                >.
            </p>
            <p v-else class="bp-lead bp-muted">Für diese Kostenstelle gibt es noch kein Budget aus den Vorjahren.</p>
        </div>

        <!-- Planung -->
        <div class="bp-card bp-plan">
            <h3>Dein Budget für {{ year }}</h3>
            <p v-if="manageScope && !toPlan" class="bp-alert warning">
                Diese Kostenstelle ist als „nicht zu planen“ markiert. Budgetverantwortliche sehen sie nicht.
            </p>

            <Confetti ref="confetti" />
            <DecisionResult v-if="showResult" :decision="decision!" :plan="plan!" :year="year" />
            <div v-else-if="thanks && status === 'submitted'" class="bp-thanks" role="status">
                <div aria-hidden="true" class="bp-thanks-emoji">🎉</div>
                <div>
                    <h3>Vielen Dank{{ user.firstName ? `, ${user.firstName}` : '' }}!</h3>
                    <p>
                        Deine Planung für <strong>{{ line.number }} {{ line.name }}</strong> über
                        <strong>{{ formatCents(total) }}</strong> ist beim Finanz-Team angekommen. Danke, dass du dir
                        die Zeit dafür genommen hast – damit können wir als Gemeinde gut und verlässlich planen. 💙
                    </p>
                    <div class="bp-thanks-actions">
                        <button v-if="nextLine" class="bp-btn bp-btn-white" type="button" @click="emit('next')">
                            Weiter mit {{ nextLine.number }} {{ nextLine.name }} →
                        </button>
                        <span v-else-if="!manageScope" class="bp-thanks-done">
                            🙌 Das war deine letzte offene Kostenstelle – alles erledigt!
                        </span>
                    </div>
                </div>
            </div>
            <div v-else-if="status === 'submitted'" class="bp-thanks small" role="status">
                <div aria-hidden="true" class="bp-thanks-emoji">✅</div>
                <p>
                    <strong>Eingereicht – danke!</strong>
                    <template v-if="!admin">
                        Die Planung liegt beim Finanz-Team; ändern kann sie nur noch das Finanz-Team. Hinweise und
                        Rückfragen kannst du unten als Notiz ergänzen.
                    </template>
                    <template v-else-if="!manageScope">
                        Als Finanz-Team kannst du in der Übersicht darüber entscheiden.
                    </template>
                    <template v-else>
                        Die Entscheidung des Leitungsteams trägst du unten ein, der Wunsch bleibt dabei erhalten.
                    </template>
                    <button
                        v-if="canUnlock && !editingRequest"
                        class="bp-link-btn"
                        type="button"
                        @click="editingRequest = true"
                    >
                        Wunsch selbst ändern
                    </button>
                    <button v-if="nextLine" class="bp-link-btn" type="button" @click="emit('next')">
                        Weiter mit {{ nextLine.number }} {{ nextLine.name }} →
                    </button>
                </p>
            </div>

            <!-- Alles in einem Bereich: Positionen, Summe, Einreichen -->
            <div v-if="!showResult" class="bp-plan-box" :class="{ 'bp-step-edit': !locked }">
                <p v-if="!locked" class="bp-plan-intro">
                    Trage <strong>pro Zweck eine Zeile</strong> ein: wofür und wie viel Euro, z. B. Material,
                    Veranstaltungen oder Anschaffungen.
                </p>
                <button
                    v-if="!locked && reference?.budget && !hasAmounts"
                    class="bp-link-btn bp-take-over"
                    type="button"
                    @click="takeOverReference"
                >
                    ↳ Budget von {{ refYear }} ({{ formatCents(reference.budget) }}) als Position übernehmen
                </button>

                <p v-if="locked && !rows.length" class="bp-muted">Es wurden keine Positionen geplant.</p>
                <div v-if="rows.length" class="bp-positions">
                    <div aria-hidden="true" class="bp-position-labels">
                        <span>Wofür?</span>
                        <span class="num">Betrag in €</span>
                    </div>
                    <div v-for="(row, index) in rows" :key="row.id" class="bp-position">
                        <div class="bp-position-main">
                            <input
                                v-model="row.label"
                                :aria-label="`Position ${index + 1}: wofür?`"
                                :disabled="locked"
                                placeholder="z. B. Bastelmaterial"
                            />
                            <div class="bp-amount">
                                <input
                                    v-model="row.amountText"
                                    :aria-label="`Position ${index + 1}: Betrag in Euro`"
                                    :class="{ invalid: invalidRows.includes(row.id) }"
                                    :disabled="locked"
                                    inputmode="decimal"
                                    placeholder="0,00"
                                    @blur="
                                        parseEuro(row.amountText) !== null &&
                                        row.amountText &&
                                        (row.amountText = centsToInput(parseEuro(row.amountText)!))
                                    "
                                />
                                <span>€</span>
                            </div>
                            <button
                                v-if="!locked"
                                aria-label="Position entfernen"
                                class="bp-icon-btn"
                                title="Position entfernen"
                                type="button"
                                @click="removeRow(row.id)"
                            >
                                ✕
                            </button>
                        </div>
                        <input
                            v-if="!locked || row.comment"
                            v-model="row.comment"
                            aria-label="Kurze Begründung"
                            class="bp-position-comment"
                            :disabled="locked"
                            placeholder="Kurze Begründung (optional)"
                        />
                    </div>
                    <button v-if="!locked" class="bp-btn bp-add-row" type="button" @click="addRow">
                        + Weitere Position
                    </button>
                </div>

                <div class="bp-total">
                    <div class="bp-total-row">
                        <span>Beantragtes Budget {{ year }}</span>
                        <strong>{{ formatCents(total) }}</strong>
                    </div>
                    <p v-if="difference !== null && reference && hasAmounts" class="bp-muted">
                        <template v-if="difference === 0">Genauso viel wie {{ refYear }}.</template>
                        <template v-else>
                            Das sind {{ formatCents(Math.abs(difference)) }} ({{
                                percentChange(reference.budget, total).replace(/^[+-]/, '')
                            }}) {{ difference > 0 ? 'mehr' : 'weniger' }} als {{ refYear }}.
                        </template>
                        <template v-if="bigChange && !locked">
                            Schreib bei größeren Änderungen am besten kurz in einer Notiz, warum.
                        </template>
                    </p>
                    <p v-if="current" class="bp-muted bp-small">
                        In ChurchTools ist für {{ year }} bereits ein Budget von {{ formatCents(current.budget) }}
                        hinterlegt.
                    </p>
                </div>

                <template v-if="!locked">
                    <div class="bp-actions">
                        <button
                            v-if="status !== 'submitted'"
                            class="bp-btn primary bp-submit"
                            :disabled="saving || !hasAmounts"
                            type="button"
                            @click="save('submitted')"
                        >
                            {{ saving ? 'Reiche ein …' : `✓ Planung ${year} einreichen` }}
                        </button>
                        <template v-else>
                            <button class="bp-btn primary" :disabled="saving || !dirty" type="button" @click="save()">
                                Änderungen speichern
                            </button>
                            <button class="bp-btn" :disabled="saving" type="button" @click="save('draft')">
                                Zurück auf Entwurf setzen
                            </button>
                            <button class="bp-btn" :disabled="saving" type="button" @click="cancelRequestEdit">
                                Abbrechen
                            </button>
                        </template>
                    </div>
                    <p v-if="status !== 'submitted'" class="bp-muted bp-small bp-actions-hint">
                        Mit dem Einreichen geht die Planung an das Finanz-Team und ist danach gesperrt. Es gibt kein
                        Zwischenspeichern: Wechselst du vorher die Kostenstelle, gehen die Eingaben verloren.
                    </p>
                </template>
            </div>
            <p v-if="message" class="bp-alert" :class="message.kind">{{ message.text }}</p>
            <p v-if="plan?.updatedAt" class="bp-muted bp-small">
                Zuletzt gespeichert {{ formatDateTime(plan.updatedAt) }} von {{ plan.updatedByName }}
            </p>
            <div v-if="admin && !readonly && (manageScope || plan)" class="bp-admin-actions">
                <span class="bp-muted bp-small">Finanz-Team:</span>
                <label v-if="manageScope" class="bp-check">
                    <input
                        :checked="toPlan"
                        type="checkbox"
                        @change="emit('toggleScope', line.number, ($event.target as HTMLInputElement).checked)"
                    />
                    Diese Kostenstelle ist zu planen
                </label>
                <span class="bp-spacer" />
                <DeletePlanButton
                    v-if="plan"
                    label="Planung löschen"
                    :plan="plan"
                    @deleted="props.onDeleted?.($event)"
                />
            </div>
        </div>

        <DecisionEditor
            v-if="manageScope && admin && !readonly && plan?.status === 'submitted' && !editingRequest"
            :decision="decision"
            :plan="plan"
            :user="user"
            @deleted="props.onUndecided?.($event)"
            @reload="emit('reload')"
            @saved="props.onDecided?.([$event])"
        />

        <!-- Notizen -->
        <div class="bp-card">
            <h3>Notizen</h3>
            <p class="bp-help">
                Für Hinweise und Rückfragen zwischen dir und dem Finanz-Team, z. B. warum sich ein Betrag ändert oder
                was im nächsten Jahr Besonderes ansteht.
            </p>
            <ul v-if="notes.length" class="bp-notes">
                <li v-for="note in notes" :key="note.id">
                    <div class="bp-note-head">
                        <strong>{{ note.authorName }}</strong>
                        <span class="bp-muted bp-small">{{ formatDateTime(note.createdAt) }}</span>
                        <button
                            v-if="!readonly && (note.authorId === user.id || admin)"
                            aria-label="Notiz löschen"
                            class="bp-icon-btn"
                            :disabled="noteBusy"
                            type="button"
                            @click="removeNote(note.id)"
                        >
                            ✕
                        </button>
                    </div>
                    <p class="bp-note-text">{{ note.text }}</p>
                </li>
            </ul>
            <form v-if="!readonly" class="bp-note-form" @submit.prevent="submitNote">
                <textarea v-model="noteText" placeholder="Notiz schreiben …" rows="2" />
                <button class="bp-btn" :disabled="noteBusy || !noteText.trim()" type="submit">Notiz hinzufügen</button>
            </form>
        </div>

        <!-- Verlauf: immer sichtbar -->
        <div v-if="history.length" class="bp-card bp-history">
            <h3>Budgetverlauf der letzten Jahre</h3>
            <table class="bp-table">
                <thead>
                    <tr>
                        <th>Jahr</th>
                        <th class="num">Budget</th>
                        <th class="num">Ausgegeben</th>
                        <th class="num">Verbraucht</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="entry in history" :key="entry.periodId">
                        <td>{{ entry.year }}</td>
                        <td class="num">{{ formatCents(entry.budget) }}</td>
                        <td class="num">{{ formatCents(entry.spent) }}</td>
                        <td class="num">
                            <template v-if="ratio(entry) !== null">
                                <span class="bp-meter">
                                    <span
                                        :class="{ over: ratio(entry)! > 1 }"
                                        :style="{ width: `${Math.min(100, ratio(entry)! * 100)}%` }"
                                    />
                                </span>
                                {{ Math.round(ratio(entry)! * 100) }} %
                            </template>
                            <template v-else>–</template>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
    </section>
</template>
