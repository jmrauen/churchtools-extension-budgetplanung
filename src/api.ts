import { churchtoolsClient } from '@churchtools/churchtools-client';
import {
    activeDecision,
    BUDGET_FIELD_NAME,
    budgetFieldId,
    buildDecision,
    decisionMatchesPlan,
    hasBudgetField,
    isBudgetResponsible,
    isDecision,
    isSettings,
    isSettingsMarker,
    mergeNotes,
    newId,
    parseDecision,
    parsePlan,
    parseSettings,
    planKey,
    SETTINGS_MARKER,
    type AccountingPeriod,
    type CostCenter,
    type Decision,
    type GlobalFinancePermissions,
    type GroupMembership,
    type GroupRole,
    type PersonInfo,
    type Plan,
    type PlanNote,
    type Settings,
    type StoredDecision,
    type StoredPlan,
} from './domain';

export const EXTENSION_KEY = import.meta.env.VITE_KEY || 'budgetplanung';
const CATEGORY_SHORTY = 'budgetplans';
/** Eigene Kategorie für Einstellungen: Budgetverantwortliche nur lesen, das Finanz-Team schreiben. */
const SETTINGS_SHORTY = 'budgetsettings';

export type CurrentUser = { id: number; firstName?: string; lastName?: string };
export const displayName = (user: CurrentUser) =>
    `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || `Person ${user.id}`;

export class ConflictError extends Error {
    constructor() {
        super(
            'Diese Planung wurde zwischenzeitlich von jemand anderem geändert. Der aktuelle Stand wurde geladen. Bitte prüfe ihn und trage deine Änderungen erneut ein.',
        );
        this.name = 'ConflictError';
    }
}

export function errorMessage(error: unknown, fallback: string): string {
    if (error && typeof error === 'object') {
        const response = (error as { response?: { data?: { translatedMessage?: string; message?: string } } }).response;
        const message = response?.data?.translatedMessage ?? response?.data?.message;
        if (message) return `${fallback} (${message})`;
        if (error instanceof Error && error.message)
            return error instanceof ConflictError ? error.message : `${fallback} (${error.message})`;
    }
    return fallback;
}

// ---------- ChurchTools-Stammdaten ----------

export const loadCurrentUser = () => churchtoolsClient.get<CurrentUser>('/whoami');
export const loadPeriods = () => churchtoolsClient.get<AccountingPeriod[]>('/finance/accountingperiods');
export const loadCostCenters = () => churchtoolsClient.get<CostCenter[]>('/finance/costcenters');
/** Eigene Gruppenmitgliedschaften inkl. Mitgliedsfelder (für „Budgetverantwortung"). */
export const loadMemberships = (personId: number) =>
    churchtoolsClient.get<GroupMembership[]>(`/persons/${personId}/groups`);
export async function loadGlobalPermissions(): Promise<{
    finance?: GlobalFinancePermissions;
    administerPersons: boolean;
    administerGroups: boolean;
}> {
    // „Personen administrieren“ liegt im Modul churchcore, „Gruppen administrieren“ in churchdb.
    const global = await churchtoolsClient.get<{
        finance?: GlobalFinancePermissions;
        churchcore?: { 'administer persons'?: boolean };
        churchdb?: { 'administer groups'?: boolean };
    }>('/permissions/global');
    return {
        finance: global.finance,
        administerPersons: global.churchcore?.['administer persons'] === true,
        administerGroups: global.churchdb?.['administer groups'] === true,
    };
}

// ---------- Speicherung der Planungen im Custom Module (CCM) ----------

type Category = { id: number; shorty: string; name: string };
type Value = { id: number; dataCategoryId: number; value?: string };

let storage: Promise<{ moduleId: number; categoryId: number }> | undefined;

const moduleIdOf = async () =>
    (await churchtoolsClient.get<{ id: number }>(`/custommodules/${encodeURIComponent(EXTENSION_KEY)}`)).id;

async function resolveStorage() {
    const module = { id: await moduleIdOf() };
    const categoriesPath = `/custommodules/${module.id}/customdatacategories`;
    const categories = await churchtoolsClient.get<Category[]>(categoriesPath);
    let category = categories.find(item => item.shorty === CATEGORY_SHORTY);
    if (!category) {
        category = await churchtoolsClient.post<Category>(categoriesPath, {
            customModuleId: module.id,
            name: 'Budgetplanungen',
            shorty: CATEGORY_SHORTY,
            description: 'Budgetplanungen und Notizen der Budgetverantwortlichen je Kostenstelle und Jahr',
            data: '{}',
        });
    }
    return { moduleId: module.id, categoryId: category.id };
}

function getStorage() {
    storage ??= resolveStorage().catch(error => {
        storage = undefined;
        throw error;
    });
    return storage;
}

const valuesPath = ({ moduleId, categoryId }: { moduleId: number; categoryId: number }) =>
    `/custommodules/${moduleId}/customdatacategories/${categoryId}/customdatavalues`;

type StoredSettings = Settings & { valueId?: number };

async function fetchRows(): Promise<{
    plans: StoredPlan[];
    settings: StoredSettings;
    invalid: number;
    settingsMoved: boolean;
}> {
    const target = await getStorage();
    const rows = await churchtoolsClient.get<Value[]>(valuesPath(target));
    let invalid = 0;
    let settings: StoredSettings = parseSettings({});
    let settingsMoved = false;
    const plans = rows.flatMap(row => {
        try {
            const raw: unknown = JSON.parse(row.value ?? '{}');
            if (isSettingsMarker(raw)) {
                settingsMoved = true;
                return [];
            }
            if (isSettings(raw)) {
                settings = { ...parseSettings(raw), valueId: row.id };
                return [];
            }
            return [{ ...parsePlan(raw), valueId: row.id }];
        } catch {
            invalid += 1;
            return [];
        }
    });
    return { plans, settings, invalid, settingsMoved };
}

/** Kategorie für Einstellungen suchen (nur sichtbar mit Leserecht) und optional anlegen. */
async function settingsTarget(create: boolean) {
    const { moduleId } = await getStorage();
    const categoriesPath = `/custommodules/${moduleId}/customdatacategories`;
    const categories = await churchtoolsClient.get<Category[]>(categoriesPath);
    let category = categories.find(item => item.shorty === SETTINGS_SHORTY);
    if (!category && create) {
        category = await churchtoolsClient.post<Category>(categoriesPath, {
            customModuleId: moduleId,
            name: 'Budgetplanung – Einstellungen',
            shorty: SETTINGS_SHORTY,
            description: 'Welche Kostenstellen zu planen sind. Schreibrecht nur für das Finanz-Team.',
            data: '{}',
        });
    }
    return category ? { moduleId, categoryId: category.id } : undefined;
}

/** Inhalt der Einstellungs-Kategorie: „zu planen“ und die Entscheidungen des Leitungsteams. */
async function fetchSettings(target: { moduleId: number; categoryId: number }) {
    const rows = await churchtoolsClient.get<Value[]>(valuesPath(target));
    let settings: StoredSettings | undefined;
    const decisions = new Map<string, StoredDecision>();
    let invalid = 0;
    for (const row of rows) {
        try {
            const raw: unknown = JSON.parse(row.value ?? '{}');
            if (isSettings(raw)) settings ??= { ...parseSettings(raw), valueId: row.id };
            else if (isDecision(raw)) {
                const decision = parseDecision(raw);
                decisions.set(planKey(decision.year, decision.costCenterNumber), { ...decision, valueId: row.id });
            }
        } catch {
            invalid += 1;
        }
    }
    return { settings, decisions, invalid };
}

/**
 * Einstellungs-Kategorie zum Schreiben. Übernimmt eine ältere Einstellung aus der Planungs-Kategorie, denn sobald es
 * die eigene Kategorie gibt, zählt nur noch sie.
 */
async function writableSettings() {
    const target = await settingsTarget(true);
    if (!target) throw new Error('Die Kategorie für Einstellungen konnte nicht angelegt werden.');
    const plansTarget = await getStorage();
    const [content, rows] = await Promise.all([fetchSettings(target), fetchRows()]);
    if (!content.settings && rows.settings.valueId) {
        const { valueId, ...legacy } = rows.settings;
        const created = await churchtoolsClient.post<Value>(valuesPath(target), {
            dataCategoryId: target.categoryId,
            value: JSON.stringify(legacy),
        });
        await churchtoolsClient.deleteApi(`${valuesPath(plansTarget)}/${valueId}`);
        content.settings = { ...legacy, valueId: created.id };
    }
    if (!rows.settingsMoved)
        await churchtoolsClient.post(valuesPath(plansTarget), {
            dataCategoryId: plansTarget.categoryId,
            value: JSON.stringify(SETTINGS_MARKER),
        });
    return { target, settings: content.settings, decisions: content.decisions, plans: rows.plans };
}

export async function loadPlans() {
    const { plans, settings: legacy, invalid, settingsMoved } = await fetchRows();
    // Gibt es die Einstellungs-Kategorie, zählt nur sie. Einträge in der Planungs-Kategorie werden dann ignoriert,
    // damit Budgetverantwortliche (die dort schreiben dürfen) die Einstellung nicht verändern können.
    const target = await settingsTarget(false);
    // Merker vorhanden, Kategorie aber unsichtbar: Leserecht auf die Einstellungen fehlt.
    const settingsHidden = !target && settingsMoved;
    const content = target ? await fetchSettings(target) : undefined;
    const settings = target ? content?.settings : settingsHidden ? undefined : legacy;
    return {
        plans: new Map(plans.map(plan => [planKey(plan.year, plan.costCenterNumber), plan])),
        decisions: content?.decisions ?? new Map<string, StoredDecision>(),
        scope: settings?.scope ?? {},
        invalid: invalid + (content?.invalid ?? 0),
        settingsHidden,
    };
}

/**
 * Legt fest, ob eine Kostenstelle zu planen ist (nur Finanz-Team). Liest vorher frisch, damit parallele Änderungen
 * erhalten bleiben.
 */
export async function setToPlan(costCenterNumber: string, toPlan: boolean, user: CurrentUser) {
    const { target, settings } = await writableSettings();
    const { valueId, ...current } = settings ?? { ...parseSettings({}), valueId: undefined };
    const next: Settings = {
        ...current,
        scope: { ...current.scope, [costCenterNumber]: toPlan },
        updatedAt: new Date().toISOString(),
        updatedByName: displayName(user),
    };
    const body = { dataCategoryId: target.categoryId, value: JSON.stringify(next) };
    if (valueId) await churchtoolsClient.put(`${valuesPath(target)}/${valueId}`, { id: valueId, ...body });
    else await churchtoolsClient.post(valuesPath(target), body);
    return next.scope;
}

/**
 * Liest den aktuellen Stand frisch vom Server, wendet die Änderung an und schreibt zurück.
 * So gehen gleichzeitig hinzugefügte Notizen anderer Personen nicht verloren.
 */
async function mutatePlan(template: Plan, mutate: (current: Plan, exists: boolean) => Plan): Promise<StoredPlan> {
    const target = await getStorage();
    const { plans } = await fetchRows();
    const existing = plans.find(
        plan => planKey(plan.year, plan.costCenterNumber) === planKey(template.year, template.costCenterNumber),
    );
    const { valueId, ...current } = existing ?? { ...template, valueId: 0 };
    const next = mutate(current, !!existing);
    const body = JSON.stringify(next);
    if (existing) {
        await churchtoolsClient.put(`${valuesPath(target)}/${valueId}`, {
            id: valueId,
            dataCategoryId: target.categoryId,
            value: body,
        });
        return { ...next, valueId };
    }
    const created = await churchtoolsClient.post<Value>(valuesPath(target), {
        dataCategoryId: target.categoryId,
        value: body,
    });
    return { ...next, valueId: created.id };
}

/**
 * Legt mehrere neue Planungen an (Import). Bereits vorhandene (gleiches Jahr + Kostenstelle) werden übersprungen.
 * `onProgress` meldet die Zahl der bisher angelegten Planungen.
 */
export async function importPlans(newPlans: Plan[], onProgress?: (done: number) => void) {
    const target = await getStorage();
    const { plans } = await fetchRows();
    const taken = new Set(plans.map(plan => planKey(plan.year, plan.costCenterNumber)));
    const created: StoredPlan[] = [];
    const failed: string[] = [];
    for (const plan of newPlans) {
        if (taken.has(planKey(plan.year, plan.costCenterNumber))) continue;
        try {
            const value = await churchtoolsClient.post<Value>(valuesPath(target), {
                dataCategoryId: target.categoryId,
                value: JSON.stringify(plan),
            });
            created.push({ ...plan, valueId: value.id });
            onProgress?.(created.length);
        } catch (error) {
            failed.push(`${plan.costCenterNumber}: ${errorMessage(error, 'fehlgeschlagen')}`);
        }
    }
    return { created, failed };
}

/** Speichert Positionen und Status. `baseUpdatedAt` ist der Stand, auf dem die Bearbeitung beruht. */
export function savePlan(plan: Plan, baseUpdatedAt: string | undefined, user: CurrentUser) {
    return mutatePlan(plan, (current, exists) => {
        if (exists && current.updatedAt !== baseUpdatedAt) throw new ConflictError();
        return {
            ...current,
            costCenterName: plan.costCenterName,
            groupId: plan.groupId,
            positions: plan.positions,
            status: plan.status,
            updatedAt: new Date().toISOString(),
            updatedById: user.id,
            updatedByName: displayName(user),
        };
    });
}

export function addNote(template: Plan, text: string, user: CurrentUser) {
    const note: PlanNote = {
        id: newId(),
        text: text.trim(),
        authorId: user.id,
        authorName: displayName(user),
        createdAt: new Date().toISOString(),
    };
    return mutatePlan(template, current => ({ ...current, notes: mergeNotes(current.notes, [note]) }));
}

export function deleteNote(template: Plan, noteId: string) {
    return mutatePlan(template, current => ({ ...current, notes: mergeNotes(current.notes, [], [noteId]) }));
}

// ---------- Entscheidungen des Leitungsteams (nur Finanz-Team) ----------

type Target = { moduleId: number; categoryId: number };

async function writeDecision(
    target: Target,
    decision: Decision,
    valueId: number | undefined,
    user: CurrentUser,
): Promise<StoredDecision> {
    const next: Decision = { ...decision, updatedAt: new Date().toISOString(), updatedByName: displayName(user) };
    const body = { dataCategoryId: target.categoryId, value: JSON.stringify(next) };
    if (valueId) {
        await churchtoolsClient.put(`${valuesPath(target)}/${valueId}`, { id: valueId, ...body });
        return { ...next, valueId };
    }
    const created = await churchtoolsClient.post<Value>(valuesPath(target), body);
    return { ...next, valueId: created.id };
}

/** Speichert eine Entscheidung. Eine bereits veröffentlichte bleibt veröffentlicht. */
export async function saveDecision(decision: Decision, baseUpdatedAt: string | undefined, user: CurrentUser) {
    const { target, decisions, plans } = await writableSettings();
    const key = planKey(decision.year, decision.costCenterNumber);
    const existing = decisions.get(key);
    const plan = plans.find(item => planKey(item.year, item.costCenterNumber) === key);
    // Weder eine fremde Entscheidung überschreiben noch über einen veralteten Wunsch entscheiden.
    if (
        existing?.updatedAt !== baseUpdatedAt ||
        !activeDecision(plan, decision) ||
        !decisionMatchesPlan(plan!, decision)
    )
        throw new ConflictError();
    return writeDecision(target, { ...decision, publishedAt: existing?.publishedAt }, existing?.valueId, user);
}

export async function deleteDecision(decision: StoredDecision) {
    const target = await settingsTarget(false);
    if (target) await churchtoolsClient.deleteApi(`${valuesPath(target)}/${decision.valueId}`);
}

export type BulkResult = { changed: StoredDecision[]; failed: string[] };

async function writeMany(
    target: Target,
    items: { decision: Decision; valueId?: number }[],
    user: CurrentUser,
    onProgress?: (done: number) => void,
): Promise<BulkResult> {
    const result: BulkResult = { changed: [], failed: [] };
    for (const { decision, valueId } of items) {
        try {
            result.changed.push(await writeDecision(target, decision, valueId, user));
        } catch (error) {
            result.failed.push(`${decision.costCenterNumber}: ${errorMessage(error, 'fehlgeschlagen')}`);
        }
        onProgress?.(result.changed.length + result.failed.length);
    }
    return result;
}

/** Bewilligt die angegebenen eingereichten Planungen (`planKey`) wie beantragt. Vorhandene Entscheidungen bleiben. */
export async function approveAsRequested(keys: string[], user: CurrentUser, onProgress?: (done: number) => void) {
    const { target, decisions, plans } = await writableSettings();
    const wanted = new Set(keys);
    const items = plans
        .filter(plan => {
            const key = planKey(plan.year, plan.costCenterNumber);
            return wanted.has(key) && plan.status === 'submitted' && !decisions.has(key);
        })
        .map(plan => ({ decision: buildDecision(plan) }));
    return writeMany(target, items, user, onProgress);
}

/** Veröffentlicht die angegebenen Entscheidungen, sofern sie noch zum aktuellen Wunsch passen. */
export async function publishDecisions(keys: string[], user: CurrentUser, onProgress?: (done: number) => void) {
    const { target, decisions, plans } = await writableSettings();
    const planByKey = new Map(plans.map(plan => [planKey(plan.year, plan.costCenterNumber), plan]));
    const publishedAt = new Date().toISOString();
    const items = keys.flatMap(key => {
        const plan = planByKey.get(key);
        const stored = activeDecision(plan, decisions.get(key));
        if (!plan || !stored || stored.publishedAt || !decisionMatchesPlan(plan, stored)) return [];
        const { valueId, ...decision } = stored;
        return [{ decision: { ...decision, publishedAt }, valueId }];
    });
    return writeMany(target, items, user, onProgress);
}

/** Löscht eine Planung samt Notizen und Entscheidung endgültig (nur für das Finanz-Team vorgesehen). */
export async function deletePlan(plan: StoredPlan) {
    const target = await getStorage();
    const settings = await settingsTarget(false);
    const decision =
        settings && (await fetchSettings(settings)).decisions.get(planKey(plan.year, plan.costCenterNumber));
    if (decision) await deleteDecision(decision);
    await churchtoolsClient.deleteApi(`${valuesPath(target)}/${plan.valueId}`);
}

// ---------- Budgetverantwortliche und E-Mail ----------

type PermissionDefinitions = { modules: { key: string; permissions: { authId: number; key: string }[] }[] };
type PermissionPersons = { selections: { personIds: number[] }[] };

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let index = 0;
    const worker = async () => {
        while (index < items.length) {
            const current = index++;
            results[current] = await fn(items[current]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

async function personsWithGlobalPermission(authId: number) {
    const ids: number[] = [];
    for (let page = 1; page <= 50; page++) {
        const result = await churchtoolsClient.get<PermissionPersons & { meta?: { total: number } }>(
            `/permissions/global/auths/${authId}/persons?limit=100&page=${page}`,
        );
        const found = result.selections.flatMap(selection => selection.personIds);
        ids.push(...found);
        if (!found.length || !result.meta || ids.length >= result.meta.total) break;
    }
    return new Set(ids);
}

async function groupMembers(groupId: number) {
    const members: GroupMembership[] = [];
    for (let page = 1; page <= 50; page++) {
        const result = await churchtoolsClient.get<GroupMembership[]>(
            `/groups/${groupId}/members?limit=100&page=${page}`,
        );
        members.push(...result);
        if (result.length < 100) break;
    }
    return members;
}

/** Personen mit dem Recht „Budgetplanung“ sehen. Braucht das globale Recht „Personen administrieren“. */
async function personsAllowedToOpen() {
    const definitions = await churchtoolsClient.get<PermissionDefinitions>('/permissions/definitions?scope=all');
    const viewAuth = definitions.modules
        .find(item => item.key === EXTENSION_KEY)
        ?.permissions.find(item => item.key === 'view')?.authId;
    if (!viewAuth)
        throw new Error(`Das Recht „${EXTENSION_KEY}" sehen wurde nicht gefunden. Ist die Extension installiert?`);
    return personsWithGlobalPermission(viewAuth);
}

/**
 * Ermittelt für jede Gruppe die Mitglieder mit dem Mitgliedsfeld „Budgetverantwortung" = 1.
 * Als budgetverantwortlich zählt nur, wer zusätzlich die Extension („Budgetplanung" sehen) öffnen darf.
 * Ohne das globale Recht „Personen administrieren“ lässt sich das nicht prüfen; dann ist `accessChecked` false
 * und alle mit Haken zählen.
 */
export async function loadBudgetResponsibles(groupIds: number[]) {
    const canView = await personsAllowedToOpen().catch(() => undefined);
    // Ohne Rechteabfrage (fehlt „Personen administrieren“) zählen alle mit Haken; das wird als Hinweis angezeigt.
    const accessChecked = canView !== undefined;
    const groupPersons = new Map<number, number[]>();
    const withoutAccess = new Set<number>();
    const groupsWithoutField: number[] = [];
    const membersByGroup = new Map<number, GroupMembership[]>();
    const fieldIds = new Map<number, number>();
    // Gruppen, deren Mitglieder man nicht sehen darf, werden übersprungen statt die ganze Liste scheitern zu lassen.
    const hiddenGroups: number[] = [];
    await mapLimited([...new Set(groupIds)], 5, async groupId => {
        let members: GroupMembership[];
        try {
            members = await groupMembers(groupId);
        } catch {
            hiddenGroups.push(groupId);
            return;
        }
        membersByGroup.set(groupId, members);
        const fieldId = budgetFieldId(members);
        if (fieldId !== undefined) fieldIds.set(groupId, fieldId);
        if (!hasBudgetField(members)) groupsWithoutField.push(groupId);
        const ids = [...new Set(members.filter(isBudgetResponsible).map(member => member.personId))];
        const allowed = (id: number) => !canView || canView.has(id);
        ids.filter(id => !allowed(id)).forEach(id => withoutAccess.add(id));
        groupPersons.set(groupId, ids.filter(allowed));
    });

    const ids = [...new Set([...[...groupPersons.values()].flat(), ...withoutAccess])];
    const persons = new Map<number, PersonInfo>();
    for (let start = 0; start < ids.length; start += 100) {
        const query = ids
            .slice(start, start + 100)
            .map(id => `ids[]=${id}`)
            .join('&');
        const page = await churchtoolsClient.get<PersonInfo[]>(`/persons?${query}&limit=100`);
        for (const person of page) persons.set(person.id, person);
    }
    return {
        groupPersons,
        persons,
        withoutAccess: [...withoutAccess],
        groupsWithoutField,
        membersByGroup,
        fieldIds,
        accessChecked,
        hiddenGroups,
    };
}

// ---------- Gruppen und Kostenstellen verknüpfen ----------

export type GroupOption = { id: number; name: string; imageUrl?: string | null; color?: string };

/** Gruppensuche für die Zuordnung zu Kostenstellen. */
export async function searchGroups(query: string): Promise<GroupOption[]> {
    const params = new URLSearchParams({ query: query.trim(), limit: '15' });
    const groups = await churchtoolsClient.get<
        { id: number; name: string; information?: { imageUrl?: string | null; color?: string } }[]
    >(`/groups?${params}`);
    return groups.map(group => ({
        id: group.id,
        name: group.name,
        imageUrl: group.information?.imageUrl,
        color: group.information?.color,
    }));
}

type CostCenterRecord = {
    id: number;
    number: string;
    name?: string | null;
    annotation?: string | null;
    budget?: number | null;
    accountingPeriodId: number;
    group?: { domainIdentifier: string } | null;
};

/**
 * Verknüpft eine Kostenstelle mit einer Gruppe (oder entfernt die Verknüpfung mit `null`).
 * PUT ersetzt die ganze Kostenstelle: Deshalb wird der aktuelle Stand frisch geladen und vollständig mitgeschickt,
 * sonst würden Name, Anmerkung und Budget gelöscht. Benötigt „Finanz-Stammdaten bearbeiten" und eine offene Periode.
 */
export async function setCostCenterGroup(costCenterId: number, groupId: number | null) {
    const current = await churchtoolsClient.get<CostCenterRecord>(`/finance/costcenters/${costCenterId}`);
    if (!current?.number || !current.accountingPeriodId) throw new Error('Kostenstelle konnte nicht gelesen werden.');
    await churchtoolsClient.put(`/finance/costcenters/${costCenterId}`, {
        number: current.number,
        accountingPeriodId: current.accountingPeriodId,
        name: current.name ?? null,
        annotation: current.annotation ?? null,
        budget: current.budget ?? null,
        groupId,
    });
}

/** Rollen einer Gruppe (für die Leiter-Erkennung). */
export const loadGroupRoles = (groupId: number) => churchtoolsClient.get<GroupRole[]>(`/groups/${groupId}/roles`);

/**
 * Legt in der Gruppe das Mitgliedsfeld „Budgetverantwortung" (Checkbox) an.
 * Einstellungen wie beim bestehenden Feld: Sicherheitsstufe 3, Standard „nein", nicht im Anmeldeformular.
 */
export async function createBudgetField(groupId: number): Promise<number> {
    const field = await churchtoolsClient.post<{ id: number }>(`/groups/${groupId}/memberfields/group`, {
        name: BUDGET_FIELD_NAME,
        referenceName: 'budgetverantwortung',
        fieldTypeCode: 'checkbox',
        defaultValue: false,
        securityLevel: 3,
        useInRegistrationForm: false,
        requiredInRegistrationForm: false,
        note: 'Wird von der Extension „Budgetplanung" verwendet.',
    });
    return field.id;
}

/** Setzt oder entfernt die Budgetverantwortung eines Gruppenmitglieds (ohne Benachrichtigung der Leiter). */
export async function setBudgetResponsibility(groupId: number, personId: number, fieldId: number, value: boolean) {
    await churchtoolsClient.patch(`/groups/${groupId}/members/${personId}`, {
        fields: { [fieldId]: value },
        informLeader: false,
    });
}

/** Versendet eine Mail über ChurchTools im Namen des angemeldeten Benutzers. */
export async function sendMail(personIds: number[], subject: string, html: string) {
    await churchtoolsClient.oldApi('churchhome/ajax', 'sendEMailToPersonIds', {
        ids: personIds.join(','),
        betreff: subject,
        inhalt: html,
        attachments: '',
    });
}

declare const window: Window & typeof globalThis & { settings?: { base_url?: string } };
const instanceUrl = () =>
    (window.settings?.base_url ?? import.meta.env.VITE_BASE_URL ?? window.location.origin).replace(/\/$/, '');
export const groupUrl = (groupId: number) => `${instanceUrl()}/groups/${groupId}`;
export const extensionUrl = () => {
    const base = (window.settings?.base_url ?? import.meta.env.VITE_BASE_URL ?? window.location.origin).replace(
        /\/$/,
        '',
    );
    return `${base}/ccm/${EXTENSION_KEY}/`;
};
