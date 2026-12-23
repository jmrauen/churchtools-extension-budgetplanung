// Reine Fachlogik ohne API-Zugriffe. Alle Geldbeträge in Cent (ganzzahlig), wie in der ChurchTools-Finanz-API.

/** Name des Gruppenmitgliedsfelds (Checkbox), das die Budgetverantwortung festlegt. */
export const BUDGET_FIELD_NAME = 'Budgetverantwortung';

export type AccountingPeriod = { id: number; startDate: string; endDate: string; isClosed: boolean };

export type CostCenter = {
    id: number;
    number: string;
    name: string;
    annotation?: string | null;
    budget: number | null;
    budgetSpent?: number | null;
    budgetBalance?: number | null;
    accountingPeriodId: number;
    group?: {
        title: string;
        domainIdentifier: string;
        imageUrl?: string | null;
        initials?: string;
        color?: { key?: string } | null;
    } | null;
};

/** Gruppenmitgliedschaft, wie sie /persons/{id}/groups und /groups/{id}/members liefern (nur benötigte Felder). */
export type GroupMembership = {
    personId: number;
    group?: { domainIdentifier: string } | null;
    groupTypeRoleId?: number;
    person?: { title?: string; imageUrl?: string | null } | null;
    fields?: { id?: number; name?: string; value?: unknown }[] | null;
};

export type GroupRole = { groupTypeRoleId: number; name: string; isLeader: boolean };

export type GlobalFinancePermissions = {
    'edit accounting period'?: number[];
    'edit masterdata'?: boolean;
};

export type BudgetYear = {
    year: number;
    periodId: number;
    costCenterId: number;
    budget: number | null;
    spent: number | null;
    balance: number | null;
};

/** Eine Kostenstelle über alle Buchungsperioden hinweg, zusammengeführt über die Kostenstellennummer. */
export type BudgetLine = {
    number: string;
    name: string;
    annotation?: string | null;
    groupId?: number;
    groupTitle?: string;
    groupImageUrl?: string | null;
    groupInitials?: string;
    groupColor?: string;
    responsible: boolean;
    history: BudgetYear[]; // absteigend nach Jahr
    /** Nur wenn die neueste Periode keine Gruppe hat: Gruppe aus der jüngsten früheren Periode mit Gruppe. */
    suggestedGroup?: SuggestedGroup;
};

export type SuggestedGroup = {
    id: number;
    title: string;
    imageUrl?: string | null;
    initials?: string;
    color?: string;
    year: number;
};

export type PlanPosition = { id: string; label: string; amount: number; comment?: string };
export type PlanNote = { id: string; text: string; authorId: number; authorName: string; createdAt: string };
export type PlanStatus = 'draft' | 'submitted';

export type Plan = {
    schema: 1;
    year: number;
    costCenterNumber: string;
    costCenterName: string;
    groupId?: number;
    status: PlanStatus;
    positions: PlanPosition[];
    notes: PlanNote[];
    updatedAt?: string;
    updatedById?: number;
    updatedByName?: string;
};

export type StoredPlan = Plan & { valueId: number };

const budgetField = (membership: GroupMembership) =>
    membership.fields?.find(field => field.name?.trim().toLowerCase() === BUDGET_FIELD_NAME.toLowerCase());

/** ID des Felds „Budgetverantwortung" in einer Gruppe (aus den Mitgliedsdaten), falls vorhanden. */
export const budgetFieldId = (memberships: GroupMembership[]) =>
    memberships.map(budgetField).find(field => field?.id !== undefined)?.id;

/** Mitglieder für die Auswahl: Leiter zuerst, dann alphabetisch. */
export function sortMembersForSelection(members: GroupMembership[], roles: GroupRole[]) {
    const leaderRoles = new Set(roles.filter(role => role.isLeader).map(role => role.groupTypeRoleId));
    const roleNames = new Map(roles.map(role => [role.groupTypeRoleId, role.name]));
    return members
        .map(member => ({
            personId: member.personId,
            name: member.person?.title?.trim() || `Person ${member.personId}`,
            imageUrl: member.person?.imageUrl,
            roleName: member.groupTypeRoleId !== undefined ? roleNames.get(member.groupTypeRoleId) : undefined,
            isLeader: member.groupTypeRoleId !== undefined && leaderRoles.has(member.groupTypeRoleId),
            responsible: isBudgetResponsible(member),
        }))
        .sort((a, b) => Number(b.isLeader) - Number(a.isLeader) || a.name.localeCompare(b.name, 'de'));
}

/** Hat die Gruppe das Feld „Budgetverantwortung" überhaupt (bei mindestens einem Mitglied geliefert)? */
export const hasBudgetField = (memberships: GroupMembership[]) => memberships.some(item => !!budgetField(item));

/** Mitgliedsfeld „Budgetverantwortung" ist gesetzt (Checkbox-Wert 1). */
export function isBudgetResponsible(membership: GroupMembership): boolean {
    const value = budgetField(membership)?.value;
    return value === 1 || value === true || ['1', 'true'].includes(String(value).trim().toLowerCase());
}

/** Gruppen, in denen der aktuelle Benutzer das Mitgliedsfeld „Budgetverantwortung" = 1 hat. */
export function budgetGroupIds(memberships: GroupMembership[]): Set<number> {
    return new Set(
        memberships
            .filter(item => item.group && isBudgetResponsible(item))
            .map(item => Number(item.group!.domainIdentifier)),
    );
}

/** Darf Kostenstellen bearbeiten (z. B. Gruppen zuordnen)? */
export const canEditCostCenters = (finance: GlobalFinancePermissions | undefined) =>
    finance?.['edit masterdata'] === true;

/** Kostenstelle der neuesten Periode – nur diese wird beim Zuordnen einer Gruppe geändert. */
export const latestCostCenter = (line: BudgetLine) => line.history[0];

export function isFinanceAdmin(finance: GlobalFinancePermissions | undefined): boolean {
    // Admin (Finanz-Team) ist nur, wer in den Finanzen Stammdaten bearbeiten darf.
    return finance?.['edit masterdata'] === true;
}

/** Vereinheitlicht Kostenstellennummern, z. B. „4.000" und „4000" (Tausenderpunkt in einzelnen Perioden). */
export const normalizeNumber = (number: string) => {
    const trimmed = number.trim();
    return /^[\d.\s]+$/.test(trimmed) ? trimmed.replace(/[.\s]/g, '') : trimmed;
};

export const periodYear = (period: AccountingPeriod) => Number(period.startDate.slice(0, 4));

/**
 * Führt die Kostenstellen aller Perioden über ihre Nummer zusammen.
 * `responsible` ist gesetzt, wenn die Kostenstelle in der jüngsten Periode mit einer Gruppe verknüpft ist,
 * in der der Benutzer budgetverantwortlich ist. Name und Gruppe stammen ebenfalls aus der jüngsten Periode.
 */
export function buildBudgetLines(
    costCenters: CostCenter[],
    periods: AccountingPeriod[],
    responsibleGroups: Set<number>,
): BudgetLine[] {
    const yearByPeriod = new Map(periods.map(period => [period.id, periodYear(period)]));
    const byNumber = new Map<
        string,
        { latest: CostCenter; latestYear: number; line: BudgetLine; grouped: { year: number; center: CostCenter }[] }
    >();

    for (const center of costCenters) {
        const year = yearByPeriod.get(center.accountingPeriodId);
        if (year === undefined) continue;
        const key = normalizeNumber(center.number);
        let entry = byNumber.get(key);
        if (!entry) {
            entry = {
                latest: center,
                latestYear: year,
                line: { number: key, name: '', responsible: false, history: [] },
                grouped: [],
            };
            byNumber.set(key, entry);
        }
        if (year >= entry.latestYear) {
            entry.latest = center;
            entry.latestYear = year;
        }
        if (center.group) entry.grouped.push({ year, center });
        entry.line.history.push({
            year,
            periodId: center.accountingPeriodId,
            costCenterId: center.id,
            budget: center.budget,
            spent: center.budgetSpent ?? null,
            balance: center.budgetBalance ?? null,
        });
    }

    return [...byNumber.values()]
        .map(({ latest, latestYear, line, grouped }) => ({
            ...line,
            suggestedGroup: latest.group ? undefined : previousGroup(grouped, latestYear),
            // Verantwortung zählt nur über die Gruppe der neuesten Periode.
            responsible: !!latest.group && responsibleGroups.has(Number(latest.group.domainIdentifier)),
            name: latest.name.trim(),
            annotation: latest.annotation,
            groupId: latest.group ? Number(latest.group.domainIdentifier) : undefined,
            groupTitle: latest.group?.title,
            groupImageUrl: latest.group?.imageUrl,
            groupInitials: latest.group?.initials,
            groupColor: latest.group?.color?.key,
            history: line.history.sort((a, b) => b.year - a.year),
        }))
        .sort((a, b) => a.number.localeCompare(b.number, 'de', { numeric: true }));
}

/** Gruppe der jüngsten Periode vor `beforeYear`, in der die Kostenstelle mit einer Gruppe verknüpft war. */
function previousGroup(
    grouped: { year: number; center: CostCenter }[],
    beforeYear: number,
): SuggestedGroup | undefined {
    const match = grouped.filter(entry => entry.year < beforeYear).sort((a, b) => b.year - a.year)[0];
    const group = match?.center.group;
    if (!match || !group) return undefined;
    return {
        id: Number(group.domainIdentifier),
        title: group.title,
        imageUrl: group.imageUrl,
        initials: group.initials,
        color: group.color?.key,
        year: match.year,
    };
}

/** Kostenstelle ist für die Budgetplanung relevant: mit einer Gruppe verknüpft oder hatte jemals ein Budget. */
export const isBudgetRelevant = (line: BudgetLine) =>
    line.groupId !== undefined || line.history.some(entry => (entry.budget ?? 0) > 0);

/** Abweichung der Planung vom Referenzbudget um mehr als `threshold` (0.1 = 10 %). */
export function exceedsChange(reference: number | null | undefined, planned: number | null, threshold = 0.1) {
    if (planned == null) return false;
    if (!reference) return planned > 0;
    return Math.abs(planned - reference) / Math.abs(reference) > threshold;
}

export const planTotal = (plan: Pick<Plan, 'positions'> | undefined) =>
    (plan?.positions ?? []).reduce(
        (sum, position) => sum + (Number.isFinite(position.amount) ? position.amount : 0),
        0,
    );

/** Jüngstes vorhandenes Budgetjahr vor dem Planungsjahr (falls die Vorjahresperiode noch fehlt). */
export const referenceBudget = (line: BudgetLine, planYear: number) =>
    line.history.find(entry => entry.year < planYear);

/** Einnahme oder Ausgabe, rein nach Vorzeichen: Überwiegen in der jüngsten Periode vor dem Planungsjahr mit Buchungen
 * die Einnahmen (ausgegeben < 0), ist die Kostenstelle eine Einnahme-Kostenstelle. */
export type BudgetKind = 'expense' | 'income';
export function budgetKind(line: BudgetLine, planYear: number): BudgetKind {
    const entry = line.history.find(item => item.year < planYear && !!item.spent);
    return (entry?.spent ?? 0) < 0 ? 'income' : 'expense';
}

export const budgetForYear = (line: BudgetLine, year: number) => line.history.find(entry => entry.year === year);

export function emptyPlan(line: BudgetLine, year: number): Plan {
    return {
        schema: 1,
        year,
        costCenterNumber: line.number,
        costCenterName: line.name,
        groupId: line.groupId,
        status: 'draft',
        positions: [],
        notes: [],
    };
}

/**
 * Planungen aus den in ChurchTools hinterlegten Budgets des Planungsjahrs, als „eingereicht“.
 * Nur für Kostenstellen ohne vorhandene Planung und mit einem Budget ungleich 0.
 */
export function plansFromChurchTools(
    lines: BudgetLine[],
    existing: Map<string, unknown>,
    year: number,
    author: { id: number; name: string },
    now = new Date().toISOString(),
): Plan[] {
    return lines.flatMap(line => {
        const budget = budgetForYear(line, year)?.budget;
        if (!budget || existing.has(planKey(year, line.number))) return [];
        return [
            {
                ...emptyPlan(line, year),
                status: 'submitted' as const,
                positions: [{ id: newId(), label: `Budget aus ChurchTools ${year}`, amount: budget }],
                updatedAt: now,
                updatedById: author.id,
                updatedByName: author.name,
            },
        ];
    });
}

export const planKey = (year: number, costCenterNumber: string) => `${year}:${normalizeNumber(costCenterNumber)}`;

/** Prüft gespeicherte JSON-Daten und liefert einen Plan oder wirft einen lesbaren Fehler. */
export function parsePlan(raw: unknown): Plan {
    if (!raw || typeof raw !== 'object') throw new Error('Ungültiger Planungseintrag.');
    const data = raw as Partial<Plan>;
    if (!Number.isInteger(data.year) || typeof data.costCenterNumber !== 'string')
        throw new Error('Planungseintrag ohne Jahr oder Kostenstelle.');
    const positions = Array.isArray(data.positions) ? data.positions : [];
    const notes = Array.isArray(data.notes) ? data.notes : [];
    return {
        schema: 1,
        year: data.year!,
        costCenterNumber: data.costCenterNumber,
        costCenterName: String(data.costCenterName ?? ''),
        groupId: typeof data.groupId === 'number' ? data.groupId : undefined,
        status: data.status === 'submitted' ? 'submitted' : 'draft',
        positions: positions
            .filter(p => p && typeof p === 'object')
            .map(p => ({
                id: String(p.id),
                label: String(p.label ?? ''),
                amount: Number.isInteger(p.amount) ? p.amount : 0,
                comment: p.comment ? String(p.comment) : undefined,
            })),
        notes: notes
            .filter(n => n && typeof n === 'object' && typeof n.text === 'string')
            .map(n => ({
                id: String(n.id),
                text: n.text,
                authorId: Number(n.authorId) || 0,
                authorName: String(n.authorName ?? ''),
                createdAt: String(n.createdAt ?? ''),
            })),
        updatedAt: data.updatedAt,
        updatedById: data.updatedById,
        updatedByName: data.updatedByName,
    };
}

/** Notizen beider Stände vereinen, damit gleichzeitig hinzugefügte Notizen nicht verloren gehen. */
export function mergeNotes(current: PlanNote[], incoming: PlanNote[], removedIds: string[] = []): PlanNote[] {
    const removed = new Set(removedIds);
    const byId = new Map<string, PlanNote>();
    for (const note of [...current, ...incoming]) if (!removed.has(note.id)) byId.set(note.id, note);
    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// ---------- Entscheidungen des Leitungsteams ----------

/** `requested` hält den Wunsch zum Zeitpunkt der Entscheidung fest. */
export type DecisionPosition = { id: string; label: string; requested: number; approved: number };

/**
 * Entscheidung zu einer eingereichten Planung. Liegt getrennt von der Planung (Kategorie der Einstellungen, nur vom
 * Finanz-Team beschreibbar), damit der Wunsch unverändert bleibt. Nach dem Speichern
 * sehen die Budgetverantwortlichen sie sofort.
 */
export type Decision = {
    kind: 'decision';
    schema: 1;
    year: number;
    costCenterNumber: string;
    positions: DecisionPosition[];
    reason: string;
    updatedAt?: string;
    updatedByName?: string;
};
export type StoredDecision = Decision & { valueId: number };

export const isDecision = (raw: unknown): boolean =>
    !!raw && typeof raw === 'object' && (raw as { kind?: unknown }).kind === 'decision';

export function parseDecision(raw: unknown): Decision {
    const data = raw as Partial<Decision>;
    if (!isDecision(raw) || !Number.isInteger(data.year) || typeof data.costCenterNumber !== 'string')
        throw new Error('Ungültige Entscheidung.');
    const positions = Array.isArray(data.positions) ? data.positions : [];
    if (positions.some(p => !p || !Number.isInteger(p.requested) || !Number.isInteger(p.approved)))
        throw new Error('Entscheidung mit ungültigem Betrag.');
    return {
        kind: 'decision',
        schema: 1,
        year: data.year!,
        costCenterNumber: data.costCenterNumber,
        positions: positions.map(p => ({
            id: String(p.id),
            label: String(p.label ?? ''),
            requested: p.requested,
            approved: p.approved,
        })),
        reason: String(data.reason ?? ''),
        updatedAt: data.updatedAt,
        updatedByName: data.updatedByName,
    };
}

/** Entscheidung zur Planung. Positionen ohne Eintrag in `approved` gelten als bewilligt wie beantragt. */
export const buildDecision = (plan: Plan, approved: Map<string, number> = new Map(), reason = ''): Decision => ({
    kind: 'decision',
    schema: 1,
    year: plan.year,
    costCenterNumber: plan.costCenterNumber,
    positions: plan.positions.map(position => ({
        id: position.id,
        label: position.label,
        requested: position.amount,
        approved: approved.get(position.id) ?? position.amount,
    })),
    reason: reason.trim(),
});

export const approvedTotal = (decision: Pick<Decision, 'positions'>) =>
    decision.positions.reduce((sum, position) => sum + position.approved, 0);
export const requestedTotal = (decision: Pick<Decision, 'positions'>) =>
    decision.positions.reduce((sum, position) => sum + position.requested, 0);

/** Eine Entscheidung zählt nur, solange die Planung eingereicht ist. */
export const activeDecision = <T extends Decision>(plan: Plan | undefined, decision: T | undefined): T | undefined =>
    plan?.status === 'submitted' ? decision : undefined;

/** Beruht die Entscheidung noch auf dem aktuellen Wunsch? */
export const decisionMatchesPlan = (plan: Plan, decision: Decision) =>
    plan.positions.length === decision.positions.length &&
    plan.positions.every(position =>
        decision.positions.some(item => item.id === position.id && item.requested === position.amount),
    );

// ---------- Formatierung ----------

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const formatCents = (cents: number | null | undefined) => (cents == null ? '–' : euro.format(cents / 100));

/** "1.234,56", "1234.5", "1234 €" -> Cent. Liefert null bei ungültiger Eingabe. */
export function parseEuro(input: string): number | null {
    let text = input.replace(/[€\s]/g, '');
    if (!text) return 0;
    const negative = text.startsWith('-');
    if (negative) text = text.slice(1);
    if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
    if (!/^\d+(\.\d{0,2})?$/.test(text)) return null;
    const cents = Math.round(Number(text) * 100);
    return negative ? -cents : cents;
}

export const centsToInput = (cents: number) =>
    (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatDateTime = (iso: string) =>
    iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '';

export function percentChange(from: number | null | undefined, to: number): string {
    if (!from) return '';
    const value = ((to - from) / Math.abs(from)) * 100;
    return `${value > 0 ? '+' : ''}${value.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
}

export function toCsv(rows: (string | number)[][]): string {
    const cell = (value: string | number) => {
        const text = String(value);
        return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    return '﻿' + rows.map(row => row.map(cell).join(';')).join('\r\n');
}

export const newId = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// ---------- Budgetverantwortliche ----------

export type PersonInfo = {
    id: number;
    firstName?: string;
    nickname?: string | null;
    lastName?: string;
    email?: string | null;
    imageUrl?: string | null;
};

export type ResponsibleCostCenter = {
    number: string;
    name: string;
    groupId?: number;
    groupTitle?: string;
    groupImageUrl?: string | null;
    groupInitials?: string;
    groupColor?: string;
    status: PlanStatus | 'open';
    decision?: Decision;
};

export type ResponsiblePerson = {
    id: number;
    firstName: string;
    /** Spitzname, sonst Vorname (Anrede in Mails). */
    nickname: string;
    name: string;
    email: string;
    imageUrl?: string | null;
    groups: string[];
    costCenters: ResponsibleCostCenter[];
    openCount: number;
    draftCount: number;
    submittedCount: number;
};

/**
 * Ordnet jeder Person die Kostenstellen zu, für die sie über eine verknüpfte Gruppe budgetverantwortlich ist.
 * `groupPersons`: groupId -> Personen-IDs mit dem Recht „Budgets in verknüpften Kostenstellen sehen".
 */
export function collectResponsibles(
    lines: BudgetLine[],
    groupPersons: Map<number, number[]>,
    persons: Map<number, PersonInfo>,
    plans: Map<string, Plan>,
    year: number,
    decisions: Map<string, Decision> = new Map(),
): ResponsiblePerson[] {
    const byPerson = new Map<number, ResponsiblePerson>();
    for (const line of lines) {
        if (line.groupId === undefined) continue;
        const key = planKey(year, line.number);
        const status = plans.get(key)?.status ?? 'open';
        const decision = activeDecision(plans.get(key), decisions.get(key));
        for (const personId of groupPersons.get(line.groupId) ?? []) {
            const info = persons.get(personId);
            if (!info) continue;
            let entry = byPerson.get(personId);
            if (!entry) {
                entry = {
                    id: personId,
                    firstName: info.firstName?.trim() ?? '',
                    nickname: info.nickname?.trim() || info.firstName?.trim() || '',
                    name: `${info.firstName ?? ''} ${info.lastName ?? ''}`.trim() || `Person ${personId}`,
                    email: info.email?.trim() ?? '',
                    imageUrl: info.imageUrl,
                    groups: [],
                    costCenters: [],
                    openCount: 0,
                    draftCount: 0,
                    submittedCount: 0,
                };
                byPerson.set(personId, entry);
            }
            if (entry.costCenters.some(center => center.number === line.number)) continue;
            entry.costCenters.push({
                number: line.number,
                name: line.name,
                groupId: line.groupId,
                groupTitle: line.groupTitle,
                groupImageUrl: line.groupImageUrl,
                groupInitials: line.groupInitials,
                groupColor: line.groupColor,
                status,
                decision,
            });
            if (line.groupTitle && !entry.groups.includes(line.groupTitle)) entry.groups.push(line.groupTitle);
            if (status === 'open') entry.openCount += 1;
            else if (status === 'draft') entry.draftCount += 1;
            else entry.submittedCount += 1;
        }
    }
    return [...byPerson.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Mailtext zu den Entscheidungen einer Person (Platzhalter {entscheidungen}). */
export const decisionsText = (person: Pick<ResponsiblePerson, 'costCenters'>) =>
    person.costCenters
        .flatMap(({ number, name, decision }) =>
            decision
                ? [
                      `– ${number} ${name}: beantragt ${formatCents(requestedTotal(decision))}, ` +
                          `bewilligt ${formatCents(approvedTotal(decision))}` +
                          (decision.reason ? `\n   Begründung: ${decision.reason}` : ''),
                  ]
                : [],
        )
        .join('\n');

/** Ersetzt {spitzname}, {vorname}, {name}, {kostenstellen}, {entscheidungen}, {jahr} und {link} im Mailtext (Groß-/Kleinschreibung egal). */
export function fillTemplate(text: string, values: Record<string, string>): string {
    return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key.toLowerCase()] ?? match);
}

export const escapeHtml = (value: string) =>
    value.replace(
        /[&<>"']/g,
        character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
    );

/** Klartext in einfaches Mail-HTML: Absätze, Zeilenumbrüche und anklickbare Links. */
export function textToHtml(text: string): string {
    return text
        .trim()
        .split(/\n{2,}/)
        .map(paragraph => {
            const html = escapeHtml(paragraph)
                .replace(/https?:\/\/[^\s<]+/g, url => `<a href="${url}">${url}</a>`)
                .replace(/\n/g, '<br>');
            return `<p>${html}</p>`;
        })
        .join('');
}

// ---------- Welche Kostenstellen sind zu planen? ----------

/** Kostenstellennummer -> zu planen ja/nein. Fehlt ein Eintrag, gilt `isBudgetRelevant`. */
export type PlanScope = Record<string, boolean>;

export type Settings = { kind: 'settings'; schema: 1; scope: PlanScope; updatedAt?: string; updatedByName?: string };

export const isSettings = (raw: unknown): boolean =>
    !!raw && typeof raw === 'object' && (raw as { kind?: unknown }).kind === 'settings';

/**
 * Merker in der Planungs-Kategorie: Die Einstellungen liegen in der eigenen Kategorie. Fehlt diese Kategorie für
 * jemanden, obwohl der Merker da ist, fehlt das Leserecht – dann gilt die Einstellung nicht und wir warnen.
 */
export const SETTINGS_MARKER = { kind: 'settings-moved', schema: 1 } as const;
export const isSettingsMarker = (raw: unknown): boolean =>
    !!raw && typeof raw === 'object' && (raw as { kind?: unknown }).kind === SETTINGS_MARKER.kind;

export function parseSettings(raw: unknown): Settings {
    const data = (raw ?? {}) as Partial<Settings>;
    const scope: PlanScope = {};
    if (data.scope && typeof data.scope === 'object')
        for (const [key, value] of Object.entries(data.scope))
            if (typeof value === 'boolean') scope[normalizeNumber(key)] = value;
    return { kind: 'settings', schema: 1, scope, updatedAt: data.updatedAt, updatedByName: data.updatedByName };
}

/**
 * Basisjahr der Planung: das Jahr vor dem Planungsjahr. Gibt es dafür (noch) keine Periode,
 * das jüngste frühere Jahr mit Kostenstellen.
 */
export function baseYear(lines: BudgetLine[], planYear: number): number | undefined {
    const years = lines.flatMap(line => line.history.map(entry => entry.year)).filter(year => year < planYear);
    return years.length ? Math.max(...years) : undefined;
}

/** Nur Kostenstellen, die es im Basisjahr gibt. */
export function linesForPlanYear(lines: BudgetLine[], planYear: number): BudgetLine[] {
    const year = baseYear(lines, planYear);
    return year === undefined ? [] : lines.filter(line => line.history.some(entry => entry.year === year));
}

export const isToPlan = (line: BudgetLine, scope: PlanScope) => scope[line.number] ?? isBudgetRelevant(line);

// ---------- Filter für die Übersicht ----------

export const NO_GROUP = '__none';
export type StatusKey = PlanStatus | 'open';

export type LineFilter = {
    search: string;
    /** Wie die Plakette in der Übersicht: „submitted“ heißt eingereicht, aber noch nicht entschieden. */
    status: '' | StatusKey | 'decided';
    group: string;
    scope: 'toPlan' | 'notToPlan' | 'all';
    onlyChanges: boolean;
    /** Nur in der Übersicht: fehlende Budgetverantwortliche (wird dort ausgewertet, braucht Gruppenmitglieder). */
    responsible: ResponsibleFilter;
};

export type ResponsibleFilter = '' | 'missing' | 'noGroup' | 'noResponsible';
export type ResponsibleState = 'ok' | 'noGroup' | 'noResponsible' | 'unknown';
export const matchesResponsible = (state: ResponsibleState, filter: ResponsibleFilter) =>
    !filter || (filter === 'missing' ? state === 'noGroup' || state === 'noResponsible' : state === filter);

export const defaultFilter = (): LineFilter => ({
    search: '',
    status: '',
    group: '',
    scope: 'toPlan',
    onlyChanges: false,
    responsible: '',
});

export function matchesFilter(
    line: BudgetLine,
    plan: Plan | undefined,
    filter: LineFilter,
    scope: PlanScope,
    year: number,
    decision?: Decision,
): boolean {
    const toPlan = isToPlan(line, scope);
    if (filter.scope === 'toPlan' && !toPlan) return false;
    if (filter.scope === 'notToPlan' && toPlan) return false;
    const status = activeDecision(plan, decision) ? 'decided' : (plan?.status ?? 'open');
    if (filter.status && status !== filter.status) return false;
    if (filter.group === NO_GROUP ? !!line.groupTitle : filter.group && line.groupTitle !== filter.group) return false;
    if (filter.onlyChanges && !exceedsChange(referenceBudget(line, year)?.budget, plan ? planTotal(plan) : null))
        return false;
    const query = filter.search.trim().toLowerCase();
    if (query && ![line.number, line.name, line.groupTitle ?? ''].some(text => text.toLowerCase().includes(query)))
        return false;
    return true;
}

export const groupTitles = (lines: BudgetLine[]) =>
    [...new Set(lines.map(line => line.groupTitle).filter((title): title is string => !!title))].sort((a, b) =>
        a.localeCompare(b, 'de'),
    );
