<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
    errorMessage,
    groupUrl,
    loadCostCenters,
    loadCurrentUser,
    loadGlobalPermissions,
    loadMemberships,
    loadPeriods,
    loadPlans,
    setToPlan,
    type CurrentUser,
} from './api';
import Avatar from './components/Avatar.vue';
import Overview from './components/Overview.vue';
import PlanEditor from './components/PlanEditor.vue';
import Responsibles from './components/Responsibles.vue';
import {
    activeDecision,
    approvedTotal,
    budgetGroupIds,
    buildBudgetLines,
    canEditCostCenters,
    formatCents,
    isFinanceAdmin,
    isToPlan,
    linesForPlanYear,
    planKey,
    planTotal,
    type BudgetLine,
    type PlanScope,
    type StoredDecision,
    type StoredPlan,
} from './domain';
import { usePageTitle } from './pageTitle';

const appVersion = __APP_VERSION__;
const thisYear = new Date().getFullYear();
const yearOptions = [thisYear, thisYear + 1, thisYear + 2];

const loading = ref(true);
const loadError = ref('');
const storageError = ref('');
const invalidPlans = ref(0);
const user = ref<CurrentUser>({ id: 0 });
const lines = ref<BudgetLine[]>([]);
const plans = ref(new Map<string, StoredPlan>());
const decisions = ref(new Map<string, StoredDecision>());
const admin = ref(false);
const scope = ref<PlanScope>({});
const scopeError = ref('');
const canEditGroups = ref(false);
// Gruppenmitgliedsfelder anlegen nur mit dem globalen Recht „Personen administrieren“ oder „Gruppen administrieren“.
const canCreateFields = ref(false);
// Leserecht auf die Kategorie „Budgetplanung – Einstellungen“ fehlt: „zu planen“ kann nicht gelesen werden.
const settingsHidden = ref(false);
const budgetGroups = ref(new Set<number>());
const linesError = ref('');

/** Nach dem Zuordnen einer Gruppe: Kostenstellen still im Hintergrund neu laden. */
async function reloadLines() {
    linesError.value = '';
    try {
        const [periods, costCenters] = await Promise.all([loadPeriods(), loadCostCenters()]);
        lines.value = buildBudgetLines(costCenters, periods, budgetGroups.value);
    } catch (error) {
        linesError.value = errorMessage(error, 'Die Kostenstellen konnten nicht neu geladen werden.');
    }
}

const planYear = ref(thisYear + 1);
type View = 'mine' | 'overview' | 'people';
const view = ref<View>('mine');
const selectedNumber = ref<string>();
const search = ref('');
// Smartphone: erst die Liste, nach Antippen nur die gewählte Kostenstelle (per CSS gesteuert).
const mobileDetail = ref(false);
function selectLine(number: string) {
    selectedNumber.value = number;
    mobileDetail.value = true;
    window.scrollTo({ top: 0 });
}
function backToList() {
    mobileDetail.value = false;
    window.scrollTo({ top: 0 });
}

// Übersicht: geöffnete Kostenstelle und Reihenfolge der gefilterten Liste (für Vorherige/Nächste).
const openedNumber = ref<string>();
const openedOrder = ref<string[]>([]);
const openedLine = computed(() =>
    view.value === 'overview' ? yearLines.value.find(line => line.number === openedNumber.value) : undefined,
);
const openedIndex = computed(() => openedOrder.value.indexOf(openedNumber.value ?? ''));
function openLine(number: string, order: string[]) {
    openedNumber.value = number;
    openedOrder.value = order;
    window.scrollTo({ top: 0 });
}
function step(offset: number) {
    const next = openedOrder.value[openedIndex.value + offset];
    if (next) openedNumber.value = next;
}
function setView(next: View) {
    // Erneuter Klick auf „Übersicht" führt aus der Detailansicht zurück zur Tabelle.
    if (next === 'overview') openedNumber.value = undefined;
    view.value = next;
}

const viewTitles: Record<View, string> = {
    mine: 'Meine Kostenstellen',
    overview: 'Übersicht',
    people: 'Verantwortliche',
};
usePageTitle(() => `Budgetplanung ${planYear.value}${admin.value ? ` · ${viewTitles[view.value]}` : ''}`);

// Nur Kostenstellen aus dem Jahr vor dem Planungsjahr.
const yearLines = computed(() => linesForPlanYear(lines.value, planYear.value));
const toPlanLines = computed(() => yearLines.value.filter(line => isToPlan(line, scope.value)));
// Budgetverantwortliche sehen nur Kostenstellen, die zu planen sind.
const responsibleLines = computed(() => toPlanLines.value.filter(line => line.responsible));
const isSubmitted = (line: BudgetLine) => planFor(line)?.status === 'submitted';
const visibleLines = computed(() => {
    const query = search.value.trim().toLowerCase();
    const found = query
        ? responsibleLines.value.filter(line =>
              [line.number, line.name, line.groupTitle ?? ''].some(text => text.toLowerCase().includes(query)),
          )
        : responsibleLines.value;
    // Eingereichte nach unten, sonst Reihenfolge nach Nummer beibehalten.
    return [...found].sort((a, b) => Number(isSubmitted(a)) - Number(isSubmitted(b)));
});
const showList = computed(() => visibleLines.value.length > 1 || !!search.value);
const selectedLine = computed(() => visibleLines.value.find(line => line.number === selectedNumber.value));
const planFor = (line: BudgetLine) => plans.value.get(planKey(planYear.value, line.number));
const decisionFor = (line: BudgetLine) =>
    activeDecision(planFor(line), decisions.value.get(planKey(planYear.value, line.number)));
/** In „Meine Kostenstellen“ zählen nur veröffentlichte Entscheidungen, auch für das Finanz-Team. */
const publishedFor = (line: BudgetLine) => {
    const decision = decisionFor(line);
    return decision?.publishedAt ? decision : undefined;
};

watch(visibleLines, list => {
    if (!list.some(line => line.number === selectedNumber.value)) selectedNumber.value = list[0]?.number;
});

async function load() {
    loading.value = true;
    loadError.value = '';
    try {
        const me = await loadCurrentUser();
        const [periods, costCenters, memberships, global] = await Promise.all([
            loadPeriods(),
            loadCostCenters(),
            loadMemberships(me.id),
            loadGlobalPermissions().catch(() => undefined),
        ]);
        user.value = me;
        admin.value = isFinanceAdmin(global?.finance);
        canEditGroups.value = canEditCostCenters(global?.finance);
        canCreateFields.value = !!global && (global.administerPersons || global.administerGroups);
        budgetGroups.value = budgetGroupIds(memberships);
        lines.value = buildBudgetLines(costCenters, periods, budgetGroups.value);
        if (!responsibleLines.value.length && admin.value) view.value = 'overview';
    } catch (error) {
        loadError.value = errorMessage(error, 'Die Kostenstellen konnten nicht geladen werden.');
    }
    await reloadPlans();
    loading.value = false;
}

async function reloadPlans() {
    try {
        const result = await loadPlans();
        plans.value = result.plans;
        decisions.value = result.decisions;
        scope.value = result.scope;
        invalidPlans.value = result.invalid;
        settingsHidden.value = result.settingsHidden;
        storageError.value = '';
    } catch (error) {
        storageError.value = errorMessage(
            error,
            'Die gespeicherten Planungen konnten nicht geladen werden. Prüfe, ob die Extension installiert ist und du Rechte auf die Kategorie „Budgetplanungen" hast.',
        );
    }
}

async function toggleScope(number: string, toPlan: boolean) {
    if (!admin.value) return; // „Zu planen" darf nur das Finanz-Team ändern.
    const previous = scope.value;
    scope.value = { ...previous, [number]: toPlan };
    scopeError.value = '';
    try {
        scope.value = await setToPlan(number, toPlan, user.value);
    } catch (error) {
        scope.value = previous;
        scopeError.value = errorMessage(error, `Die Einstellung für ${number} konnte nicht gespeichert werden.`);
    }
}

function onDecided(changed: StoredDecision[]) {
    const next = new Map(decisions.value);
    for (const decision of changed) next.set(planKey(decision.year, decision.costCenterNumber), decision);
    decisions.value = next;
}
function onUndecided(decision: { year: number; costCenterNumber: string }) {
    const next = new Map(decisions.value);
    next.delete(planKey(decision.year, decision.costCenterNumber));
    decisions.value = next;
}

function onDeleted(plan: StoredPlan) {
    onUndecided(plan); // Mit der Planung wird auch ihre Entscheidung gelöscht.
    const next = new Map(plans.value);
    next.delete(planKey(plan.year, plan.costCenterNumber));
    plans.value = next;
}

function onSaved(plan: StoredPlan) {
    const next = new Map(plans.value);
    next.set(planKey(plan.year, plan.costCenterNumber), plan);
    plans.value = next;
}

// Fortschritt und „Weiter zur nächsten Kostenstelle“ in „Meine Kostenstellen“.
const submittedCount = computed(
    () => responsibleLines.value.filter(line => planFor(line)?.status === 'submitted').length,
);
const allDone = computed(
    () => !!responsibleLines.value.length && submittedCount.value === responsibleLines.value.length,
);
const nextOpenLine = computed(() => {
    const list = visibleLines.value;
    const start = list.findIndex(line => line.number === selectedNumber.value);
    for (let offset = 1; offset < list.length; offset++) {
        const line = list[(start + offset) % list.length];
        if (planFor(line)?.status !== 'submitted') return line;
    }
    return undefined;
});
function selectNext() {
    if (!nextOpenLine.value) return;
    selectedNumber.value = nextOpenLine.value.number;
    mobileDetail.value = true;
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function onImported(created: StoredPlan[]) {
    const next = new Map(plans.value);
    for (const plan of created) next.set(planKey(plan.year, plan.costCenterNumber), plan);
    plans.value = next;
}

const statusLabel = (plan?: StoredPlan) => (!plan ? 'Offen' : plan.status === 'submitted' ? 'Eingereicht' : 'Entwurf');
const statusClass = (plan?: StoredPlan) => (!plan ? 'open' : plan.status);

onMounted(load);
</script>

<template>
    <div class="bp">
        <header class="bp-header">
            <div>
                <h1>Budgetplanung {{ planYear }}</h1>
                <p>
                    <template v-if="user.firstName">Hallo {{ user.firstName }}! 👋 </template>
                    Schön, dass du dabei bist. Hier planst du das Budget für die Bereiche, für die du verantwortlich
                    bist.
                </p>
            </div>
            <div class="bp-toolbar">
                <label v-if="admin" class="bp-field-inline">
                    Planungsjahr
                    <select v-model.number="planYear">
                        <option v-for="year in yearOptions" :key="year" :value="year">{{ year }}</option>
                    </select>
                </label>
                <div v-if="admin" class="bp-segmented" role="tablist">
                    <button :class="{ active: view === 'mine' }" type="button" @click="setView('mine')">
                        Meine Kostenstellen
                    </button>
                    <button :class="{ active: view === 'overview' }" type="button" @click="setView('overview')">
                        Übersicht
                    </button>
                    <button :class="{ active: view === 'people' }" type="button" @click="setView('people')">
                        Verantwortliche
                    </button>
                </div>
            </div>
        </header>

        <div v-if="loading" class="bp-card bp-center">Lade Kostenstellen …</div>

        <div v-else-if="loadError" class="bp-alert error">
            {{ loadError }}
            <button class="bp-btn" type="button" @click="load">Erneut versuchen</button>
        </div>

        <template v-else>
            <div v-if="storageError" class="bp-alert error">
                {{ storageError }}
                <button class="bp-btn" type="button" @click="reloadPlans">Erneut versuchen</button>
            </div>
            <div v-if="scopeError" class="bp-alert error">{{ scopeError }}</div>
            <div v-if="linesError" class="bp-alert error">{{ linesError }}</div>
            <div v-if="settingsHidden" class="bp-alert warning">
                Welche Kostenstellen zu planen sind, kann mit deinem Zugang nicht gelesen werden. Deshalb erscheinen
                eventuell auch Kostenstellen, die nicht geplant werden müssen, und Entscheidungen über dein Budget
                fehlen. Finanz-Team: Bitte in ChurchTools unter Rechte für die Kategorie „Budgetplanung – Einstellungen“
                das Recht „Daten sehen“ vergeben.
            </div>
            <div v-if="invalidPlans" class="bp-alert warning">
                {{ invalidPlans }} gespeicherte Planungseinträge konnten nicht gelesen werden und werden ausgeblendet.
            </div>

            <template v-if="view === 'overview'">
                <!-- Bleibt beim Öffnen einer Kostenstelle erhalten, damit Filter und Scrollposition stimmen. -->
                <Overview
                    v-show="!openedLine"
                    :can-create-fields="canCreateFields"
                    :can-edit-groups="canEditGroups"
                    :decisions="decisions"
                    :lines="yearLines"
                    :plans="plans"
                    :scope="scope"
                    :user="user"
                    :year="planYear"
                    @decided="onDecided"
                    @deleted="onDeleted"
                    @group-changed="reloadLines"
                    @imported="onImported"
                    @open="openLine"
                    @toggle-scope="toggleScope"
                />
                <div v-if="openedLine" class="bp-detail-wrap">
                    <div class="bp-detail-nav">
                        <button class="bp-btn" type="button" @click="openedNumber = undefined">← Zur Übersicht</button>
                        <span class="bp-spacer" />
                        <span v-if="openedIndex >= 0" class="bp-muted bp-small">
                            {{ openedIndex + 1 }} von {{ openedOrder.length }}
                        </span>
                        <button class="bp-btn" :disabled="openedIndex <= 0" type="button" @click="step(-1)">
                            ‹ Vorherige
                        </button>
                        <button
                            class="bp-btn"
                            :disabled="openedIndex < 0 || openedIndex >= openedOrder.length - 1"
                            type="button"
                            @click="step(1)"
                        >
                            Nächste ›
                        </button>
                    </div>
                    <PlanEditor
                        :key="`${openedLine.number}-${planYear}`"
                        :admin="admin"
                        :can-edit-groups="canEditGroups"
                        :decision="decisionFor(openedLine)"
                        :line="openedLine"
                        manage-scope
                        :plan="planFor(openedLine)"
                        :readonly="!!storageError"
                        :to-plan="isToPlan(openedLine, scope)"
                        :user="user"
                        :year="planYear"
                        @decided="onDecided"
                        @deleted="onDeleted"
                        @group-changed="reloadLines"
                        @reload="reloadPlans"
                        @saved="onSaved"
                        @toggle-scope="toggleScope"
                        @undecided="onUndecided"
                    />
                </div>
            </template>

            <Responsibles
                v-else-if="view === 'people'"
                :decisions="decisions"
                :lines="toPlanLines"
                :plans="plans"
                :year="planYear"
            />

            <div v-else-if="view === 'mine' && !visibleLines.length && !search" class="bp-card bp-empty">
                <h2>Keine Kostenstellen gefunden</h2>
                <p>
                    Du bist derzeit für keine Kostenstelle budgetverantwortlich. Budgetverantwortlich ist, wer in einer
                    Gruppe, die mit einer Kostenstelle verknüpft ist, beim Gruppenmitgliedsfeld
                    <strong>„Budgetverantwortung“</strong> einen Haken hat.
                </p>
                <p class="bp-muted">Wende dich an das Finanz-Team, wenn das nicht stimmt.</p>
            </div>

            <template v-else>
                <div v-if="responsibleLines.length" class="bp-progress-card" :class="{ done: allDone }">
                    <div class="bp-progress-text">
                        <strong>{{ submittedCount }} von {{ responsibleLines.length }} eingereicht</strong>
                        <span>{{
                            allDone
                                ? '🎉 Alles erledigt – ganz herzlichen Dank für deine Planung!'
                                : submittedCount
                                  ? '💪 Super, du bist schon gut dabei!'
                                  : '🌱 Los geht’s – jede Kostenstelle zählt.'
                        }}</span>
                    </div>
                    <div
                        :aria-valuemax="responsibleLines.length"
                        :aria-valuenow="submittedCount"
                        class="bp-progress"
                        role="progressbar"
                    >
                        <span :style="{ width: `${(submittedCount / responsibleLines.length) * 100}%` }" />
                    </div>
                </div>
                <div class="bp-layout" :class="{ single: !showList, 'show-detail': mobileDetail }">
                    <aside v-if="showList" class="bp-list">
                        <input
                            v-if="visibleLines.length > 6 || search"
                            v-model="search"
                            class="bp-search"
                            placeholder="Suchen …"
                            type="search"
                        />
                        <div
                            v-for="line in visibleLines"
                            :key="line.number"
                            :aria-pressed="line.number === selectedNumber"
                            class="bp-list-item"
                            :class="{ active: line.number === selectedNumber }"
                            role="button"
                            tabindex="0"
                            @click="selectLine(line.number)"
                            @keydown.enter.self.prevent="selectLine(line.number)"
                            @keydown.space.self.prevent="selectLine(line.number)"
                        >
                            <span class="bp-list-title">
                                <span class="bp-number">{{ line.number }}</span> {{ line.name }}
                            </span>
                            <a
                                v-if="line.groupId !== undefined"
                                class="bp-group-link bp-small"
                                :href="groupUrl(line.groupId)"
                                rel="noopener"
                                target="_blank"
                                title="Gruppe in ChurchTools öffnen"
                                @click.stop
                            >
                                <Avatar
                                    :color="line.groupColor"
                                    :image-url="line.groupImageUrl"
                                    :initials="line.groupInitials"
                                    :label="line.groupTitle ?? 'Gruppe'"
                                    :round="false"
                                    :size="18"
                                />
                                {{ line.groupTitle ?? `Gruppe ${line.groupId}` }} ↗
                            </a>
                            <span v-else class="bp-muted bp-small">Keine Gruppe verknüpft</span>
                            <span class="bp-list-meta">
                                <span class="bp-muted">
                                    <template v-if="publishedFor(line)">
                                        bewilligt {{ formatCents(approvedTotal(publishedFor(line)!)) }}
                                    </template>
                                    <template v-else>{{
                                        planFor(line) ? formatCents(planTotal(planFor(line))) : 'noch keine Planung'
                                    }}</template>
                                </span>
                                <span v-if="publishedFor(line)" class="bp-badge decided">Entschieden</span>
                                <span v-else class="bp-badge" :class="statusClass(planFor(line))">{{
                                    statusLabel(planFor(line))
                                }}</span>
                            </span>
                        </div>
                        <p v-if="!visibleLines.length" class="bp-muted bp-center">Keine Treffer.</p>
                    </aside>

                    <div v-if="selectedLine" class="bp-main">
                        <button v-if="showList" class="bp-btn bp-back bp-mobile-only" type="button" @click="backToList">
                            ← Alle Kostenstellen
                        </button>
                        <PlanEditor
                            :key="`${selectedLine.number}-${planYear}`"
                            :admin="admin"
                            :decision="publishedFor(selectedLine)"
                            :line="selectedLine"
                            :next-line="nextOpenLine"
                            :plan="planFor(selectedLine)"
                            :readonly="!!storageError || (!selectedLine.responsible && !admin)"
                            :to-plan="isToPlan(selectedLine, scope)"
                            :user="user"
                            :year="planYear"
                            @deleted="onDeleted"
                            @next="selectNext"
                            @reload="reloadPlans"
                            @saved="onSaved"
                            @toggle-scope="toggleScope"
                        />
                    </div>
                </div>
            </template>
        </template>

        <footer class="bp-footer bp-muted">Budgetplanung v{{ appVersion }}</footer>
    </div>
</template>
