<script setup lang="ts">
import { computed, defineEmits, defineProps, onBeforeUnmount, ref, watch } from 'vue';
import { displayName, errorMessage, groupUrl, importPlans, loadBudgetResponsibles, type CurrentUser } from '../api';
import {
    formatCents,
    groupTitles,
    hasBudgetField,
    isBudgetResponsible,
    isToPlan,
    matchesFilter,
    percentChange,
    planKey,
    plansFromChurchTools,
    planTotal,
    referenceBudget,
    toCsv,
    type BudgetLine,
    type GroupMembership,
    type PlanScope,
    type StoredPlan,
} from '../domain';
import { useStoredFilter } from '../useStoredFilter';
import { toXlsx } from '../xlsx';
import Avatar from './Avatar.vue';
import DeletePlanButton from './DeletePlanButton.vue';
import FilterBar from './FilterBar.vue';
import GroupPicker from './GroupPicker.vue';
import ResponsibleEditor from './ResponsibleEditor.vue';

const props = defineProps<{
    lines: BudgetLine[];
    plans: Map<string, StoredPlan>;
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
const accessChecked = ref(true);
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
        accessChecked.value = result.accessChecked;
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

const rows = computed(() =>
    props.lines
        .map(line => {
            const plan = props.plans.get(planKey(props.year, line.number));
            return { line, plan };
        })
        .filter(({ line, plan }) => matchesFilter(line, plan, filter.value, props.scope, props.year))
        .map(({ line, plan }) => ({
            line,
            plan,
            toPlan: isToPlan(line, props.scope),
            reference: referenceBudget(line, props.year),
            planned: plan ? planTotal(plan) : null,
            status: !plan ? 'Offen' : plan.status === 'submitted' ? 'Eingereicht' : 'Entwurf',
        })),
);

const open = (number: string) =>
    emit(
        'open',
        number,
        rows.value.map(row => row.line.number),
    );

const totals = computed(() => ({
    reference: rows.value.reduce((sum, row) => sum + (row.reference?.budget ?? 0), 0),
    spent: rows.value.reduce((sum, row) => sum + (row.reference?.spent ?? 0), 0),
    planned: rows.value.reduce((sum, row) => sum + (row.planned ?? 0), 0),
    submitted: rows.value.filter(row => row.plan?.status === 'submitted').length,
}));

const euro = (cents: number | null | undefined) => (cents == null ? null : cents / 100);
const euroText = (value: number | null) => (value == null ? '' : value.toFixed(2).replace('.', ','));

// ---------- Export (Excel / CSV, je Position oder je Kostenstelle) ----------
const exportAggregatedKey = 'budgetplanung:export:aggregated';
const exportAggregated = ref(readStored(exportAggregatedKey) === '1');
watch(exportAggregated, value => writeStored(exportAggregatedKey, value ? '1' : '0'));
function readStored(key: string) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}
function writeStored(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // ignorieren
    }
}

type ExportCell = string | number | null;
function exportTable(aggregated: boolean) {
    const header = [
        'Kostenstelle',
        'Name',
        'Zu planen',
        'Gruppe',
        'Budgetverantwortliche',
        'Referenzjahr',
        'Budget Referenzjahr',
        'Ausgegeben Referenzjahr',
        `Planung ${props.year}`,
        'Status',
        ...(aggregated ? ['Anzahl Positionen'] : ['Position', 'Positionsbetrag', 'Begründung']),
        'Notizen',
    ];
    const moneyColumns = aggregated ? [6, 7, 8] : [6, 7, 8, 11];
    const widths = aggregated
        ? [12, 32, 10, 24, 32, 12, 16, 16, 16, 12, 12, 50]
        : [12, 32, 10, 24, 32, 12, 16, 16, 16, 12, 32, 16, 40, 50];
    const rowsOut: ExportCell[][] = [];
    for (const row of rows.value) {
        const base: ExportCell[] = [
            row.line.number,
            row.line.name,
            row.toPlan ? 'ja' : 'nein',
            row.line.groupTitle ?? '',
            (responsiblesFor(row.line)?.people ?? [])
                .map(person => (person.access ? person.name : `${person.name} (ohne Zugriff)`))
                .join(', '),
            row.reference?.year ?? '',
            euro(row.reference?.budget),
            euro(row.reference?.spent),
            euro(row.planned),
            row.status,
        ];
        const notes = (row.plan?.notes ?? []).map(note => `${note.authorName}: ${note.text}`).join(' | ');
        const positions = row.plan?.positions ?? [];
        if (aggregated) rowsOut.push([...base, positions.length, notes]);
        else if (!positions.length) rowsOut.push([...base, '', null, '', notes]);
        else
            positions.forEach((position, index) =>
                rowsOut.push([
                    ...base,
                    position.label,
                    euro(position.amount),
                    position.comment ?? '',
                    index ? '' : notes,
                ]),
            );
    }
    return { header, rows: rowsOut, moneyColumns, widths };
}

function download(content: BlobPart, type: string, filename: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([content], { type }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportFile(format: 'xlsx' | 'csv') {
    const aggregated = exportAggregated.value;
    const table = exportTable(aggregated);
    const filename = `budgetplanung-${props.year}${aggregated ? '-kostenstellen' : '-positionen'}.${format}`;
    if (format === 'csv') {
        const money = new Set(table.moneyColumns);
        const data = [
            table.header,
            ...table.rows.map(row =>
                row.map((cell, i) => (money.has(i) ? euroText(cell as number | null) : (cell ?? ''))),
            ),
        ];
        download(toCsv(data), 'text/csv;charset=utf-8', filename);
    } else {
        download(
            toXlsx({ name: `Planung ${props.year}`, ...table }) as Uint8Array<ArrayBuffer>,
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            filename,
        );
    }
}
</script>

<template>
    <div class="bp-card">
        <div class="bp-section-head">
            <div>
                <h2>Übersicht Planung {{ year }}</h2>
                <p class="bp-muted bp-small">Klick auf eine Zeile öffnet die Kostenstelle.</p>
            </div>
            <div class="bp-export">
                <label
                    class="bp-small bp-export-option"
                    title="Eine Zeile je Kostenstelle statt einer Zeile je Planungsposition"
                >
                    <input v-model="exportAggregated" type="checkbox" />
                    pro Kostenstelle zusammenfassen
                </label>
                <div class="bp-export-buttons">
                    <button class="bp-btn" :disabled="!rows.length" type="button" @click="exportFile('xlsx')">
                        Excel exportieren
                    </button>
                    <button class="bp-btn" :disabled="!rows.length" type="button" @click="exportFile('csv')">
                        CSV
                    </button>
                </div>
            </div>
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

        <FilterBar v-model="filter" :groups="groups" :shown="rows.length" :total="lines.length" />
        <div class="bp-stats">
            <div class="bp-stat">
                <span class="bp-muted">Letztes Budget</span><strong>{{ formatCents(totals.reference) }}</strong>
            </div>
            <div class="bp-stat">
                <span class="bp-muted">Davon ausgegeben</span><strong>{{ formatCents(totals.spent) }}</strong>
            </div>
            <div class="bp-stat highlight">
                <span class="bp-muted">Geplant {{ year }}</span
                ><strong>{{ formatCents(totals.planned) }}</strong>
                <small v-if="totals.planned" class="bp-muted">{{
                    percentChange(totals.reference, totals.planned)
                }}</small>
            </div>
            <div class="bp-stat">
                <span class="bp-muted">Eingereicht</span>
                <strong>{{ totals.submitted }} / {{ rows.length }}</strong>
            </div>
        </div>
        <p v-if="responsiblesError" class="bp-alert info bp-small">{{ responsiblesError }}</p>
        <p v-if="!accessChecked && !responsiblesError" class="bp-alert info bp-small">
            Ob die Personen die Budgetplanung öffnen dürfen, konnte nicht geprüft werden. Dafür ist das globale Recht
            „Personen administrieren“ nötig. Angezeigt werden alle mit Haken bei „Budgetverantwortung“.
        </p>
        <p v-if="setupMessage" class="bp-alert success bp-small">{{ setupMessage }}</p>
        <div class="bp-scroll">
            <table class="bp-table bp-cards bp-cards-overview">
                <thead>
                    <tr>
                        <th title="Muss diese Kostenstelle geplant werden?">Zu planen</th>
                        <th>Kostenstelle</th>
                        <th>Gruppe · Budgetverantwortliche</th>
                        <th class="num">Letztes Budget<br /><small>davon ausgegeben</small></th>
                        <th class="num">Planung {{ year }}<br /><small>Veränderung</small></th>
                        <th>Status</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="row in rows"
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
                                                : 'Die Gruppe hat kein Gruppenmitgliedsfeld „Budgetverantwortung“. Anlegen darf es nur, wer das globale Recht „Personen administrieren“ hat.'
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
                        <td class="num" data-label="Letztes Budget / ausgegeben">
                            {{ formatCents(row.reference?.budget) }}
                            <small v-if="row.reference" class="bp-muted">({{ row.reference.year }})</small>
                            <div class="bp-sub">{{ formatCents(row.reference?.spent) }}</div>
                        </td>
                        <td class="num" :data-label="`Planung ${year}`">
                            {{ formatCents(row.planned) }}
                            <div v-if="row.planned != null" class="bp-sub">
                                {{ percentChange(row.reference?.budget, row.planned) }}
                            </div>
                        </td>
                        <td class="bp-card-status">
                            <span class="bp-badge" :class="row.plan ? row.plan.status : 'open'">{{ row.status }}</span>
                            <div v-if="row.plan?.notes.length" class="bp-sub" title="Notizen">
                                💬 {{ row.plan.notes.length }}
                            </div>
                        </td>
                        <td class="bp-row-delete" @click.stop>
                            <DeletePlanButton v-if="row.plan" :plan="row.plan" @deleted="emit('deleted', $event)" />
                        </td>
                    </tr>
                    <tr v-if="!rows.length">
                        <td class="bp-muted bp-center" colspan="7">Keine Kostenstellen passen zum Filter.</td>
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
