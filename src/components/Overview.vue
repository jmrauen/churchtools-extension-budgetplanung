<script setup lang="ts">
import { computed, defineEmits, defineProps, onBeforeUnmount, ref, watch } from 'vue';
import { displayName, errorMessage, groupUrl, importPlans, loadBudgetResponsibles, type CurrentUser } from '../api';
import {
    activeDecision,
    approvedTotal,
    budgetKind,
    formatCents,
    groupTitles,
    hasBudgetField,
    isBudgetResponsible,
    isToPlan,
    matchesFilter,
    matchesResponsible,
    percentChange,
    planKey,
    plansFromChurchTools,
    planTotal,
    referenceBudget,
    type BudgetKind,
    type BudgetLine,
    type GroupMembership,
    type PlanScope,
    type ResponsibleState,
    type StoredDecision,
    type StoredPlan,
} from '../domain';
import { useStoredFilter } from '../useStoredFilter';
import { toXlsx } from '../xlsx';
import Avatar from './Avatar.vue';
import DecisionPanel from './DecisionPanel.vue';
import DeletePlanButton from './DeletePlanButton.vue';
import FilterBar from './FilterBar.vue';
import GroupPicker from './GroupPicker.vue';
import ResponsibleEditor from './ResponsibleEditor.vue';

const props = defineProps<{
    lines: BudgetLine[];
    plans: Map<string, StoredPlan>;
    decisions: Map<string, StoredDecision>;
    year: number;
    scope: PlanScope;
    canEditGroups?: boolean;
    canCreateFields?: boolean;
    user: CurrentUser;
}>();
const emit = defineEmits<{
    deleted: [plan: StoredPlan];
    toggleScope: [number: string, toPlan: boolean];
    open: [number: string, order: string[]];
    groupChanged: [];
    imported: [plans: StoredPlan[]];
    decided: [decisions: StoredDecision[]];
}>();

const filter = useStoredFilter('overview');

// ---------- Budgets aus ChurchTools als Planung übernehmen ----------
const importable = computed(() =>
    plansFromChurchTools(props.lines, props.plans, props.year, {
        id: props.user.id,
        name: displayName(props.user),
    }),
);
const importTotal = computed(() =>
    importable.value.reduce((sum, plan) => sum + plan.positions.reduce((s, p) => s + p.amount, 0), 0),
);
const importConfirm = ref(false);
const importBusy = ref(false);
const importDone = ref(0);
const importMessage = ref<{ kind: 'success' | 'error'; text: string }>();
async function runImport() {
    importBusy.value = true;
    importDone.value = 0;
    importMessage.value = undefined;
    try {
        const count = importable.value.length;
        const { created, failed } = await importPlans(importable.value, done => (importDone.value = done));
        if (created.length) emit('imported', created);
        importMessage.value = failed.length
            ? { kind: 'error', text: `${created.length} von ${count} übernommen. Fehler: ${failed.join(' · ')}` }
            : { kind: 'success', text: `${created.length} Planungen für ${props.year} aus ChurchTools übernommen.` };
    } catch (cause) {
        importMessage.value = { kind: 'error', text: errorMessage(cause, 'Der Import ist fehlgeschlagen.') };
    } finally {
        importBusy.value = false;
        importConfirm.value = false;
    }
}

// ---------- Budgetverantwortliche je Gruppe ----------
type Responsible = { id: number; name: string; imageUrl?: string | null; access: boolean };
type GroupResponsibles = { hasField: boolean; people: Responsible[] };
const responsibles = ref(new Map<number, GroupResponsibles>());
const membersByGroup = ref(new Map<number, GroupMembership[]>());
const fieldIds = ref(new Map<number, number>());
const responsiblesLoading = ref(false);
const responsiblesError = ref('');
const hiddenGroups = ref(new Set<number>());
const groupIds = computed(() =>
    [...new Set(props.lines.flatMap(line => (line.groupId === undefined ? [] : [line.groupId])))].sort((a, b) => a - b),
);
let loadId = 0;
async function loadResponsibles() {
    const id = ++loadId;
    responsiblesLoading.value = true;
    responsiblesError.value = '';
    try {
        const result = await loadBudgetResponsibles(groupIds.value);
        if (id !== loadId) return;
        const next = new Map<number, GroupResponsibles>();
        for (const [groupId, members] of result.membersByGroup) {
            const withAccess = new Set(result.groupPersons.get(groupId) ?? []);
            const seen = new Set<number>();
            const people: Responsible[] = [];
            for (const member of members.filter(isBudgetResponsible)) {
                if (seen.has(member.personId)) continue;
                seen.add(member.personId);
                const person = result.persons.get(member.personId);
                const name =
                    `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim() ||
                    member.person?.title ||
                    `Person ${member.personId}`;
                people.push({
                    id: member.personId,
                    name,
                    imageUrl: person?.imageUrl ?? member.person?.imageUrl,
                    access: withAccess.has(member.personId),
                });
            }
            people.sort((a, b) => Number(b.access) - Number(a.access) || a.name.localeCompare(b.name, 'de'));
            next.set(groupId, { hasField: hasBudgetField(members), people });
        }
        responsibles.value = next;
        hiddenGroups.value = new Set(result.hiddenGroups);
        membersByGroup.value = result.membersByGroup;
        fieldIds.value = result.fieldIds;
    } catch (cause) {
        if (id === loadId)
            responsiblesError.value = errorMessage(cause, 'Die Budgetverantwortlichen konnten nicht geladen werden.');
    } finally {
        if (id === loadId) responsiblesLoading.value = false;
    }
}
// Neu laden, sobald sich die verknüpften Gruppen ändern (z. B. nach einer Zuordnung).
watch(() => groupIds.value.join(','), loadResponsibles, { immediate: true });
// ---------- Feld anlegen / Verantwortliche zuordnen (Dialog) ----------
const setupLine = ref<BudgetLine>();
const setupMessage = ref('');
function openSetup(line: BudgetLine) {
    setupMessage.value = '';
    setupLine.value = line;
    document.addEventListener('keydown', onSetupKey);
}
function closeSetup() {
    setupLine.value = undefined;
    document.removeEventListener('keydown', onSetupKey);
}
function onSetupKey(event: KeyboardEvent) {
    if (event.key === 'Escape') closeSetup();
}
function setupSaved() {
    setupMessage.value = `Budgetverantwortung für „${setupLine.value?.groupTitle ?? 'die Gruppe'}“ gespeichert.`;
    closeSetup();
}
onBeforeUnmount(() => document.removeEventListener('keydown', onSetupKey));

const responsiblesFor = (line: BudgetLine) =>
    line.groupId === undefined ? undefined : responsibles.value.get(line.groupId);
const groups = computed(() => groupTitles(props.lines));

/** Gibt es für die Kostenstelle jemanden mit Budgetverantwortung? 'unknown', solange es sich nicht sagen lässt. */
function responsibleState(line: BudgetLine): ResponsibleState {
    if (line.groupId === undefined) return 'noGroup';
    const info = responsiblesFor(line);
    if (!info || hiddenGroups.value.has(line.groupId)) return 'unknown';
    return info.people.length ? 'ok' : 'noResponsible';
}
const toPlanLines = computed(() => props.lines.filter(line => isToPlan(line, props.scope)));
const missingResponsible = computed(() => {
    const states = toPlanLines.value.map(responsibleState);
    const noGroup = states.filter(state => state === 'noGroup').length;
    const noResponsible = states.filter(state => state === 'noResponsible').length;
    return { noGroup, noResponsible, total: noGroup + noResponsible };
});
function showMissing(kind: 'missing' | 'noGroup' | 'noResponsible') {
    filter.value = { ...filter.value, scope: 'toPlan', responsible: kind };
}

const rows = computed(() =>
    props.lines
        .map(line => {
            const plan = props.plans.get(planKey(props.year, line.number));
            return { line, plan };
        })
        .filter(
            ({ line, plan }) =>
                matchesFilter(line, plan, filter.value, props.scope, props.year) &&
                matchesResponsible(responsibleState(line), filter.value.responsible),
        )
        .map(({ line, plan }) => ({
            line,
            plan,
            toPlan: isToPlan(line, props.scope),
            kind: budgetKind(line, props.year),
            reference: referenceBudget(line, props.year),
            planned: plan ? planTotal(plan) : null,
            decision: activeDecision(plan, props.decisions.get(planKey(props.year, line.number))),
            status: !plan ? 'Offen' : plan.status === 'submitted' ? 'Eingereicht' : 'Entwurf',
        }))
        .map(row => {
            const income = row.kind === 'income';
            // Bei Einnahmen werden Beträge unabhängig von der Vorzeichen-Konvention positiv gezeigt:
            // ChurchTools führt Einnahmen im Ist negativ, Budgets und übernommene Planungen oft ebenfalls.
            const planSign = income && (row.planned ?? 0) < 0 ? -1 : 1;
            const budget = row.reference?.budget ?? null;
            const actual = row.reference?.spent == null ? null : income ? -row.reference.spent : row.reference.spent;
            return {
                ...row,
                planSign,
                planned: row.planned == null ? null : row.planned * planSign,
                approved: row.decision ? approvedTotal(row.decision) * planSign : null,
                budget: income && budget != null ? Math.abs(budget) : budget,
                // Ist im Referenzjahr als positiver Betrag: ausgegeben bzw. eingenommen.
                actual,
                // Vergleichswert für die Veränderung: Budget bei Ausgaben, Ist bei Einnahmen.
                compare: income ? actual : budget,
            };
        }),
);

/** Referenzjahr der Übersicht (das häufigste der angezeigten Zeilen) und ob es noch läuft. */
const refYear = computed(() => {
    const counts = new Map<number, number>();
    for (const row of rows.value)
        if (row.reference) counts.set(row.reference.year, (counts.get(row.reference.year) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? props.year - 1;
});
const refRunning = computed(() => refYear.value >= new Date().getFullYear());
const refLabel = computed(() => `${refYear.value}${refRunning.value ? ' (bisher)' : ''}`);

type OverviewRow = (typeof rows.value)[number];
const KIND_TITLES: Record<BudgetKind, string> = { expense: 'Ausgaben', income: 'Einnahmen' };
const sum = (list: OverviewRow[], value: (row: OverviewRow) => number | null | undefined) =>
    list.reduce((total, row) => total + (value(row) ?? 0), 0);
const sections = computed(() =>
    (['expense', 'income'] as BudgetKind[])
        .map(kind => {
            const list = rows.value.filter(row => row.kind === kind);
            return {
                kind,
                title: KIND_TITLES[kind],
                rows: list,
                reference: sum(list, row => row.budget),
                actual: sum(list, row => row.actual),
                compare: sum(list, row => row.compare),
                planned: sum(list, row => row.planned),
                approved: sum(list, row => row.approved),
                // Beantragt nur der entschiedenen Kostenstellen, damit die Differenz vergleichbar ist.
                decidedPlanned: sum(list, row => (row.decision ? row.planned : 0)),
                decided: list.filter(row => row.decision).length,
            };
        })
        .filter(section => section.rows.length),
);
const sectionOf = (kind: BudgetKind) => sections.value.find(section => section.kind === kind);

const open = (number: string) =>
    emit(
        'open',
        number,
        sections.value.flatMap(section => section.rows.map(row => row.line.number)),
    );

const totals = computed(() => ({
    expense: sectionOf('expense'),
    income: sectionOf('income'),
    submitted: rows.value.filter(row => row.plan?.status === 'submitted').length,
}));

/** Differenz bewilligt zu beantragt mit Vorzeichen, z. B. „+100,00 €“. */
const differenceText = (requested: number, approved: number) =>
    approved === requested
        ? 'wie beantragt'
        : `${approved > requested ? '+' : ''}${formatCents(approved - requested)} zum Wunsch`;
const decisionStatus = (decision?: StoredDecision) =>
    !decision ? '' : decision.publishedAt ? 'veröffentlicht' : 'nicht veröffentlicht';

const euro = (cents: number | null | undefined) => (cents == null ? null : cents / 100);

// ---------- Excel-Export: Blatt 1 je Budget, Blatt 2 je Wunsch ----------
type ExportCell = string | number | null;
const responsibleNames = (line: BudgetLine) =>
    (responsiblesFor(line)?.people ?? [])
        .map(person => (person.access ? person.name : `${person.name} (ohne Zugriff)`))
        .join(', ');

/** Excel: Einnahmen negativ (wie in der ChurchTools-Buchhaltung), Ausgaben positiv. */
const signed = (row: OverviewRow, cents: number | null | undefined) =>
    euro(cents == null || cents === 0 || row.kind === 'expense' ? cents : -cents);

function budgetSheet() {
    const header = [
        'Kostenstelle',
        'Name',
        'Zu planen',
        'Gruppe',
        'Budgetverantwortliche',
        'Art',
        'Referenzjahr',
        'Budget Referenzjahr',
        'Ist Referenzjahr',
        `Planung ${props.year}`,
        `Bewilligt ${props.year}`,
        'Differenz zum Wunsch',
        'Status',
        'Entscheidung',
        'Begründung der Entscheidung',
        'Anzahl Wünsche',
        'Notizen',
    ];
    const rowsOut: ExportCell[][] = sections.value
        .flatMap(section => section.rows)
        .map(row => [
            row.line.number,
            row.line.name,
            row.toPlan ? 'ja' : 'nein',
            row.line.groupTitle ?? '',
            responsibleNames(row.line),
            row.kind === 'income' ? 'Einnahme' : 'Ausgabe',
            row.reference?.year ?? '',
            signed(row, row.budget),
            signed(row, row.actual),
            signed(row, row.planned),
            signed(row, row.approved),
            signed(row, row.approved == null ? null : row.approved - (row.planned ?? 0)),
            row.status,
            decisionStatus(row.decision),
            row.decision?.reason ?? '',
            row.plan?.positions.length ?? 0,
            (row.plan?.notes ?? []).map(note => `${note.authorName}: ${note.text}`).join(' | '),
        ]);
    return {
        name: 'Budgets',
        header,
        rows: rowsOut,
        moneyColumns: [7, 8, 9, 10, 11],
        widths: [12, 32, 10, 24, 32, 10, 12, 16, 16, 16, 16, 18, 12, 18, 50, 14, 50],
    };
}

const approvedAmount = (row: OverviewRow, positionId: string) => {
    const amount = row.decision?.positions.find(position => position.id === positionId)?.approved;
    return amount === undefined ? null : amount * row.planSign;
};

function wishSheet() {
    const header = ['Kostenstelle', 'Name', 'Gruppe', 'Art', 'Status', 'Wunsch', 'Betrag', 'Bewilligt', 'Begründung'];
    const rowsOut: ExportCell[][] = sections.value
        .flatMap(section => section.rows)
        .flatMap(row =>
            (row.plan?.positions ?? []).map((position): ExportCell[] => [
                row.line.number,
                row.line.name,
                row.line.groupTitle ?? '',
                row.kind === 'income' ? 'Einnahme' : 'Ausgabe',
                row.status,
                position.label,
                signed(row, position.amount * row.planSign),
                signed(row, approvedAmount(row, position.id)),
                position.comment ?? '',
            ]),
        );
    return {
        name: 'Wünsche',
        header,
        rows: rowsOut,
        moneyColumns: [6, 7],
        widths: [12, 32, 24, 10, 12, 36, 14, 14, 50],
    };
}

function exportExcel() {
    const bytes = toXlsx([budgetSheet(), wishSheet()]) as Uint8Array<ArrayBuffer>;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
        new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
    link.download = `budgetplanung-${props.year}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
</script>

<template>
    <div class="bp-card">
        <div class="bp-section-head">
            <div>
                <h2>Übersicht Planung {{ year }}</h2>
                <p class="bp-muted bp-small">Klick auf eine Zeile öffnet die Kostenstelle.</p>
            </div>
            <button class="bp-btn" :disabled="!rows.length" type="button" @click="exportExcel">
                Excel exportieren
            </button>
        </div>

        <div v-if="importable.length || importMessage" class="bp-import">
            <template v-if="importable.length">
                <div>
                    <strong>In ChurchTools gibt es schon Budgets für {{ year }}.</strong>
                    <p class="bp-muted bp-small">
                        {{ importable.length }} Kostenstellen haben in den ChurchTools-Finanzen ein Budget für
                        {{ year }} (zusammen {{ formatCents(importTotal) }}), aber noch keine Planung hier. Du kannst
                        sie als eingereichte Planung übernehmen. Vorhandene Planungen bleiben unverändert.
                    </p>
                </div>
                <div class="bp-import-actions">
                    <button v-if="!importConfirm" class="bp-btn primary" type="button" @click="importConfirm = true">
                        Budgets {{ year }} übernehmen …
                    </button>
                    <template v-else>
                        <span class="bp-small">{{ importable.length }} Planungen anlegen?</span>
                        <button class="bp-btn primary" :disabled="importBusy" type="button" @click="runImport">
                            {{ importBusy ? `Übernehme … ${importDone}/${importable.length}` : 'Ja, übernehmen' }}
                        </button>
                        <button class="bp-btn" :disabled="importBusy" type="button" @click="importConfirm = false">
                            Abbrechen
                        </button>
                    </template>
                </div>
            </template>
            <p v-if="importMessage" class="bp-alert" :class="importMessage.kind">{{ importMessage.text }}</p>
        </div>

        <DecisionPanel
            :decisions="decisions"
            :lines="toPlanLines"
            :plans="plans"
            :user="user"
            :year="year"
            @decided="emit('decided', $event)"
        />

        <div v-if="missingResponsible.total" class="bp-alert warning bp-missing">
            <span>
                ⚠️ {{ missingResponsible.total }}
                {{
                    missingResponsible.total === 1 ? 'zu planende Kostenstelle hat' : 'zu planende Kostenstellen haben'
                }}
                noch keine Budgetverantwortlichen:
                <span v-if="missingResponsible.noGroup" class="bp-nowrap"
                    ><button class="bp-link-btn" type="button" @click="showMissing('noGroup')">
                        {{ missingResponsible.noGroup }} ohne Gruppe</button
                    ><template v-if="missingResponsible.noResponsible">,</template></span
                >{{ ' ' }}
                <button
                    v-if="missingResponsible.noResponsible"
                    class="bp-link-btn"
                    type="button"
                    @click="showMissing('noResponsible')"
                >
                    {{ missingResponsible.noResponsible }} mit Gruppe, aber ohne Budgetverantwortung
                </button>
            </span>
            <button
                v-if="filter.responsible"
                class="bp-btn"
                type="button"
                @click="filter = { ...filter, responsible: '' }"
            >
                Alle anzeigen
            </button>
            <button v-else class="bp-btn" type="button" @click="showMissing('missing')">Nur diese anzeigen</button>
        </div>
        <FilterBar v-model="filter" :groups="groups" responsible-filter :shown="rows.length" :total="lines.length" />
        <div class="bp-stats">
            <template v-if="totals.expense">
                <div class="bp-stat">
                    <span class="bp-muted">Ausgaben: Budget {{ refYear }}</span
                    ><strong>{{ formatCents(totals.expense.reference) }}</strong>
                </div>
                <div class="bp-stat">
                    <span class="bp-muted">Ausgegeben {{ refLabel }}</span
                    ><strong>{{ formatCents(totals.expense.actual) }}</strong>
                </div>
                <div class="bp-stat highlight">
                    <span class="bp-muted">Ausgaben geplant {{ year }}</span
                    ><strong>{{ formatCents(totals.expense.planned) }}</strong>
                    <small v-if="totals.expense.planned" class="bp-muted">{{
                        percentChange(totals.expense.reference, totals.expense.planned)
                    }}</small>
                </div>
                <div v-if="totals.expense.decided" class="bp-stat highlight">
                    <span class="bp-muted">Ausgaben bewilligt {{ year }}</span
                    ><strong>{{ formatCents(totals.expense.approved) }}</strong>
                    <small class="bp-muted"
                        >{{ totals.expense.decided }} von {{ totals.expense.rows.length }} entschieden</small
                    >
                </div>
            </template>
            <template v-if="totals.income">
                <div class="bp-stat">
                    <span class="bp-muted">Eingenommen {{ refLabel }}</span
                    ><strong>{{ formatCents(totals.income.actual) }}</strong>
                </div>
                <div class="bp-stat highlight">
                    <span class="bp-muted">Einnahmen geplant {{ year }}</span
                    ><strong>{{ formatCents(totals.income.planned) }}</strong>
                    <small v-if="totals.income.planned" class="bp-muted">{{
                        percentChange(totals.income.actual, totals.income.planned)
                    }}</small>
                </div>
                <div v-if="totals.income.decided" class="bp-stat highlight">
                    <span class="bp-muted">Einnahmen bewilligt {{ year }}</span
                    ><strong>{{ formatCents(totals.income.approved) }}</strong>
                    <small class="bp-muted"
                        >{{ totals.income.decided }} von {{ totals.income.rows.length }} entschieden</small
                    >
                </div>
            </template>
            <div class="bp-stat">
                <span class="bp-muted">Eingereicht</span>
                <strong>{{ totals.submitted }} / {{ rows.length }}</strong>
            </div>
        </div>
        <p v-if="responsiblesError" class="bp-alert info bp-small">{{ responsiblesError }}</p>
        <p v-if="setupMessage" class="bp-alert success bp-small">{{ setupMessage }}</p>
        <div class="bp-scroll">
            <table class="bp-table bp-cards bp-cards-overview">
                <thead>
                    <tr>
                        <th title="Muss diese Kostenstelle geplant werden?">Zu planen</th>
                        <th>Kostenstelle</th>
                        <th>Gruppe · Budgetverantwortliche</th>
                        <th class="num">
                            Letztes Budget<br /><small
                                >ausgegeben bzw. eingenommen{{ refRunning ? ' (bisher)' : '' }}</small
                            >
                        </th>
                        <th class="num">Planung {{ year }}<br /><small>Veränderung</small></th>
                        <th class="num">Bewilligt {{ year }}<br /><small>Differenz zum Wunsch</small></th>
                        <th>Status</th>
                        <th />
                    </tr>
                </thead>
                <tbody v-for="section in sections" :key="section.kind">
                    <tr class="bp-kind-row">
                        <td colspan="8">
                            {{ section.title }}
                            <small class="bp-muted">({{ section.rows.length }} Kostenstellen)</small>
                        </td>
                    </tr>
                    <tr
                        v-for="row in section.rows"
                        :key="row.line.number"
                        class="bp-row-click"
                        :class="{ 'bp-row-muted': !row.toPlan }"
                        tabindex="0"
                        title="Kostenstelle öffnen"
                        @click="open(row.line.number)"
                        @keydown.enter.self="open(row.line.number)"
                    >
                        <td class="bp-center-cell" @click.stop>
                            <input
                                :aria-label="`${row.line.number} ist zu planen`"
                                :checked="row.toPlan"
                                type="checkbox"
                                @change="
                                    emit('toggleScope', row.line.number, ($event.target as HTMLInputElement).checked)
                                "
                            />
                        </td>
                        <td class="bp-card-title">
                            <span class="bp-number">{{ row.line.number }}</span> {{ row.line.name }}
                        </td>
                        <td class="bp-group-cell">
                            <a
                                v-if="row.line.groupId !== undefined"
                                class="bp-group-link"
                                :href="groupUrl(row.line.groupId)"
                                rel="noopener"
                                target="_blank"
                                title="Gruppe in ChurchTools öffnen"
                                @click.stop
                                @keydown.enter.stop
                            >
                                <Avatar
                                    :color="row.line.groupColor"
                                    :image-url="row.line.groupImageUrl"
                                    :initials="row.line.groupInitials"
                                    :label="row.line.groupTitle ?? 'Gruppe'"
                                    :round="false"
                                    :size="20"
                                />
                                {{ row.line.groupTitle ?? `Gruppe ${row.line.groupId}` }} ↗
                            </a>
                            <span v-else-if="!(canEditGroups && row.line.suggestedGroup)" class="bp-muted">–</span>
                            <GroupPicker v-if="canEditGroups" :line="row.line" @saved="emit('groupChanged')" />
                            <div class="bp-resp-block">
                                <template v-if="row.line.groupId === undefined" />
                                <span v-else-if="responsiblesLoading && !responsibles.size" class="bp-muted">…</span>
                                <span v-else-if="responsiblesError" class="bp-muted" :title="responsiblesError">?</span>
                                <span
                                    v-else-if="hiddenGroups.has(row.line.groupId)"
                                    class="bp-muted bp-small"
                                    title="Du darfst die Mitglieder dieser Gruppe nicht sehen."
                                    >nicht sichtbar</span
                                >
                                <span
                                    v-else-if="responsiblesFor(row.line) && !responsiblesFor(row.line)!.hasField"
                                    class="bp-resp-missing"
                                >
                                    <span
                                        class="bp-small warning-text"
                                        :title="
                                            canCreateFields
                                                ? 'Die Gruppe hat kein Gruppenmitgliedsfeld „Budgetverantwortung“.'
                                                : 'Die Gruppe hat kein Gruppenmitgliedsfeld „Budgetverantwortung“. Anlegen darf es nur, wer das globale Recht „Personen administrieren“ oder „Gruppen administrieren“ hat.'
                                        "
                                        >Feld fehlt</span
                                    >
                                    <button
                                        v-if="canCreateFields"
                                        class="bp-link-btn"
                                        type="button"
                                        @click.stop="openSetup(row.line)"
                                    >
                                        Feld anlegen
                                    </button>
                                </span>
                                <span v-else-if="!responsiblesFor(row.line)?.people.length" class="bp-resp-missing">
                                    <span class="bp-small negative">niemand</span>
                                    <button class="bp-link-btn" type="button" @click.stop="openSetup(row.line)">
                                        Zuordnen
                                    </button>
                                </span>
                                <div v-else class="bp-resp-list">
                                    <span
                                        v-for="person in responsiblesFor(row.line)!.people"
                                        :key="person.id"
                                        class="bp-resp"
                                        :class="{ 'no-access': !person.access }"
                                        :title="
                                            person.access
                                                ? person.name
                                                : `${person.name} darf die Budgetplanung nicht öffnen („Budgetplanung“ sehen fehlt)`
                                        "
                                    >
                                        <Avatar :image-url="person.imageUrl" :label="person.name" :size="20" />
                                        {{ person.name }}
                                        <small v-if="!person.access">(kein Zugriff)</small>
                                    </span>
                                </div>
                            </div>
                        </td>
                        <td
                            class="num"
                            :data-label="
                                row.kind === 'income' ? 'Letztes Budget / eingenommen' : 'Letztes Budget / ausgegeben'
                            "
                        >
                            {{ formatCents(row.budget) }}
                            <small v-if="row.reference" class="bp-muted">({{ row.reference.year }})</small>
                            <div class="bp-sub">
                                <template v-if="row.kind === 'income' && row.actual != null">eingenommen </template
                                >{{ formatCents(row.actual) }}
                            </div>
                        </td>
                        <td class="num" :data-label="`Planung ${year}`">
                            {{ formatCents(row.planned) }}
                            <div v-if="row.planned != null" class="bp-sub">
                                {{ percentChange(row.compare, row.planned) }}
                            </div>
                        </td>
                        <td class="num" :data-label="`Bewilligt ${year}`">
                            {{ formatCents(row.approved) }}
                            <div v-if="row.approved != null" class="bp-sub">
                                {{ differenceText(row.planned ?? 0, row.approved) }}
                            </div>
                        </td>
                        <td class="bp-card-status">
                            <template v-if="row.decision">
                                <span class="bp-badge decided">Entschieden</span>
                                <div class="bp-sub">{{ decisionStatus(row.decision) }}</div>
                            </template>
                            <span v-else class="bp-badge" :class="row.plan ? row.plan.status : 'open'">{{
                                row.status
                            }}</span>
                            <div v-if="row.plan?.notes.length" class="bp-sub" title="Notizen">
                                💬 {{ row.plan.notes.length }}
                            </div>
                        </td>
                        <td class="bp-row-delete" @click.stop>
                            <DeletePlanButton v-if="row.plan" :plan="row.plan" @deleted="emit('deleted', $event)" />
                        </td>
                    </tr>
                    <tr class="bp-kind-total">
                        <td colspan="3">Summe {{ section.title }}</td>
                        <td
                            class="num"
                            :data-label="section.kind === 'income' ? 'eingenommen' : 'Letztes Budget / ausgegeben'"
                        >
                            <template v-if="section.kind === 'expense'">{{ formatCents(section.reference) }}</template>
                            <div class="bp-sub">{{ formatCents(section.actual) }}</div>
                        </td>
                        <td class="num" :data-label="`Planung ${year}`">
                            {{ formatCents(section.planned) }}
                            <div v-if="section.planned" class="bp-sub">
                                {{ percentChange(section.compare, section.planned) }}
                            </div>
                        </td>
                        <td class="num" :data-label="`Bewilligt ${year}`">
                            <template v-if="section.decided">
                                {{ formatCents(section.approved) }}
                                <div class="bp-sub">
                                    {{ differenceText(section.decidedPlanned, section.approved) }}
                                </div>
                            </template>
                        </td>
                        <td colspan="2" />
                    </tr>
                </tbody>
                <tbody v-if="!rows.length">
                    <tr>
                        <td class="bp-muted bp-center" colspan="8">Keine Kostenstellen passen zum Filter.</td>
                    </tr>
                </tbody>
            </table>
        </div>
        <Teleport to="body">
            <div
                v-if="setupLine && setupLine.groupId !== undefined"
                class="bp bp-modal-backdrop"
                @mousedown.self="closeSetup"
            >
                <div aria-modal="true" class="bp-card bp-modal" role="dialog">
                    <div class="bp-section-head">
                        <div class="bp-person">
                            <Avatar
                                :color="setupLine.groupColor"
                                :image-url="setupLine.groupImageUrl"
                                :initials="setupLine.groupInitials"
                                :label="setupLine.groupTitle ?? 'Gruppe'"
                                :round="false"
                                :size="40"
                            />
                            <div>
                                <h2>Budgetverantwortung einrichten</h2>
                                <p class="bp-muted bp-small">
                                    {{ setupLine.groupTitle ?? `Gruppe ${setupLine.groupId}` }} · Kostenstelle
                                    {{ setupLine.number }} {{ setupLine.name }}
                                </p>
                            </div>
                        </div>
                        <button class="bp-btn" type="button" @click="closeSetup">Schließen</button>
                    </div>
                    <ResponsibleEditor
                        :key="setupLine.groupId"
                        :can-create-field="canCreateFields"
                        :field-id="fieldIds.get(setupLine.groupId)"
                        :group-id="setupLine.groupId"
                        :group-title="setupLine.groupTitle ?? `Gruppe ${setupLine.groupId}`"
                        :members="membersByGroup.get(setupLine.groupId) ?? []"
                        @changed="loadResponsibles"
                        @saved="setupSaved"
                    />
                </div>
            </div>
        </Teleport>
    </div>
</template>
