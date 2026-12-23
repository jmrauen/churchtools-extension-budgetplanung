import { describe, expect, it } from 'vitest';
import {
    activeDecision,
    approvedTotal,
    budgetFieldId,
    budgetGroupIds,
    budgetKind,
    buildBudgetLines,
    buildDecision,
    collectResponsibles,
    decisionMatchesPlan,
    decisionsText,
    defaultFilter,
    exceedsChange,
    fillTemplate,
    hasBudgetField,
    isBudgetRelevant,
    isBudgetResponsible,
    isFinanceAdmin,
    isSettings,
    isToPlan,
    linesForPlanYear,
    matchesFilter,
    matchesResponsible,
    mergeNotes,
    NO_GROUP,
    parseDecision,
    parseEuro,
    parsePlan,
    parseSettings,
    planKey,
    plansFromChurchTools,
    planTotal,
    requestedTotal,
    sortMembersForSelection,
    textToHtml,
    toCsv,
    type AccountingPeriod,
    type CostCenter,
} from '../src/domain';

const periods: AccountingPeriod[] = [
    { id: 11, startDate: '2024-01-01', endDate: '2024-12-31', isClosed: true },
    { id: 15, startDate: '2025-01-01', endDate: '2025-12-31', isClosed: false },
];
const center = (id: number, number: string, periodId: number, groupId?: number, budget = 1000): CostCenter => ({
    id,
    number,
    name: `KST ${number} `,
    budget,
    budgetSpent: 400,
    budgetBalance: budget - 400,
    accountingPeriodId: periodId,
    group: groupId ? { title: `Gruppe ${groupId}`, domainIdentifier: String(groupId) } : null,
});

describe('budgetGroupIds', () => {
    const membership = (groupId: string, value: unknown, name = 'Budgetverantwortung') => ({
        personId: 1,
        group: { domainIdentifier: groupId },
        fields: [{ id: 330, name, value }],
    });

    it('nimmt nur Gruppen mit Mitgliedsfeld „Budgetverantwortung" = 1', () => {
        const ids = budgetGroupIds([
            membership('9', '1'),
            membership('36', '0'),
            membership('8', '1', 'Anderes Feld'),
            { personId: 1, group: { domainIdentifier: '7' }, fields: null },
            membership('40', 1, ' budgetverantwortung '),
        ]);
        expect([...ids].sort()).toEqual([40, 9]);
    });

    it('erkennt, ob eine Gruppe das Feld hat', () => {
        expect(hasBudgetField([membership('9', '0')])).toBe(true);
        expect(hasBudgetField([{ personId: 1, fields: [] }])).toBe(false);
        expect(isBudgetResponsible(membership('9', 'true'))).toBe(true);
    });
});

describe('plansFromChurchTools', () => {
    const line = (number: string, budget: number | null) => ({
        number,
        name: `KST ${number}`,
        responsible: false,
        history: [{ year: 2026, periodId: 1, costCenterId: 1, budget, spent: null, balance: null }],
    });

    it('übernimmt Budgets ungleich 0 ohne vorhandene Planung als eingereicht', () => {
        const plans = plansFromChurchTools(
            [line('1', 5000), line('2', 0), line('3', null), line('4', -2000), line('5', 100)],
            new Map([[planKey(2026, '5'), {}]]),
            2026,
            { id: 7, name: 'Test' },
        );
        expect(plans.map(plan => [plan.costCenterNumber, plan.status, plan.positions[0].amount])).toEqual([
            ['1', 'submitted', 5000],
            ['4', 'submitted', -2000],
        ]);
        expect(plans[0].updatedByName).toBe('Test');
    });
});

describe('linesForPlanYear', () => {
    const line = (number: string, years: number[]) => ({
        number,
        name: number,
        responsible: false,
        history: years.map(year => ({
            year,
            periodId: year,
            costCenterId: 1,
            budget: null,
            spent: null,
            balance: null,
        })),
    });
    const all = [line('1', [2026, 2025]), line('2', [2025]), line('3', [2027])];

    it('zeigt nur Kostenstellen aus dem Jahr vor dem Planungsjahr', () => {
        expect(linesForPlanYear(all, 2027).map(l => l.number)).toEqual(['1']);
        expect(linesForPlanYear(all, 2026).map(l => l.number)).toEqual(['1', '2']);
    });

    it('nimmt das jüngste frühere Jahr, wenn das Vorjahr fehlt', () => {
        expect(linesForPlanYear(all, 2029).map(l => l.number)).toEqual(['3']);
        expect(linesForPlanYear(all, 2025)).toEqual([]);
    });
});

describe('buildBudgetLines', () => {
    it('führt Perioden über die Nummer zusammen und markiert Verantwortung', () => {
        const lines = buildBudgetLines(
            [center(1, '4000', 11, 8, 2000), center(2, '4000', 15, 8, 2500), center(3, '5000', 15, 9)],
            periods,
            new Set([8]),
        );
        expect(lines.map(line => line.number)).toEqual(['4000', '5000']);
        expect(lines[0]).toMatchObject({ name: 'KST 4000', responsible: true, groupId: 8, groupTitle: 'Gruppe 8' });
        expect(lines[0].history.map(entry => [entry.year, entry.budget])).toEqual([
            [2025, 2500],
            [2024, 2000],
        ]);
        expect(lines[1].responsible).toBe(false);
    });

    it('führt „4.000" und „4000" zusammen', () => {
        const lines = buildBudgetLines([center(1, '4.000', 11, 8), center(2, '4000', 15, 8)], periods, new Set([8]));
        expect(lines).toHaveLength(1);
        expect(lines[0].number).toBe('4000');
        expect(lines[0].history).toHaveLength(2);
    });

    it('zählt Verantwortung nur über die Gruppe der neuesten Periode', () => {
        const lines = buildBudgetLines(
            [center(1, '7000', 11, 8), center(2, '7000', 15), center(3, '7010', 11), center(4, '7010', 15, 8)],
            periods,
            new Set([8]),
        );
        expect(lines.map(line => [line.number, line.responsible])).toEqual([
            ['7000', false],
            ['7010', true],
        ]);
    });

    it('schlägt die Gruppe aus dem Vorjahr vor, wenn die neueste Periode keine hat', () => {
        const lines = buildBudgetLines(
            [center(1, '7000', 11, 8), center(2, '7000', 15), center(3, '7010', 11, 8), center(4, '7010', 15, 9)],
            periods,
            new Set(),
        );
        expect(lines[0].suggestedGroup).toMatchObject({ id: 8, title: 'Gruppe 8', year: 2024 });
        expect(lines[1].suggestedGroup).toBeUndefined();
    });

    it('sortiert Nummern numerisch und ignoriert unbekannte Perioden', () => {
        const lines = buildBudgetLines(
            [center(1, '10000', 15), center(2, '900', 15), center(3, '1', 99)],
            periods,
            new Set(),
        );
        expect(lines.map(line => line.number)).toEqual(['900', '10000']);
    });
});

describe('budgetKind', () => {
    const line = (history: [number, number | null][]) =>
        ({
            number: '1',
            name: 'x',
            responsible: false,
            history: history.map(([year, spent]) => ({
                year,
                periodId: year,
                costCenterId: year,
                budget: null,
                spent,
                balance: null,
            })),
        }) as Parameters<typeof budgetKind>[0];
    it('erkennt Einnahmen am negativen Ist der jüngsten Vorperiode mit Buchungen', () => {
        expect(
            budgetKind(
                line([
                    [2025, -5000],
                    [2024, 300],
                ]),
                2026,
            ),
        ).toBe('income');
        expect(
            budgetKind(
                line([
                    [2025, 0],
                    [2024, -300],
                ]),
                2026,
            ),
        ).toBe('income');
        expect(
            budgetKind(
                line([
                    [2026, -100],
                    [2025, 2000],
                ]),
                2026,
            ),
        ).toBe('expense');
        expect(budgetKind(line([[2025, null]]), 2026)).toBe('expense');
        expect(budgetKind(line([]), 2026)).toBe('expense');
    });
});

describe('matchesResponsible', () => {
    it('filtert fehlende Budgetverantwortliche', () => {
        expect(matchesResponsible('ok', '')).toBe(true);
        expect(matchesResponsible('noGroup', 'missing')).toBe(true);
        expect(matchesResponsible('noResponsible', 'missing')).toBe(true);
        expect(matchesResponsible('unknown', 'missing')).toBe(false);
        expect(matchesResponsible('ok', 'missing')).toBe(false);
        expect(matchesResponsible('noGroup', 'noResponsible')).toBe(false);
        expect(matchesResponsible('noResponsible', 'noResponsible')).toBe(true);
    });
});

describe('isFinanceAdmin', () => {
    it('erkennt Bearbeitungsrechte an Buchungsperioden', () => {
        expect(isFinanceAdmin({ 'edit accounting period': [], 'edit masterdata': false })).toBe(false);
        expect(isFinanceAdmin({ 'edit accounting period': [15] })).toBe(false);
        expect(isFinanceAdmin({ 'edit masterdata': true })).toBe(true);
        expect(isFinanceAdmin(undefined)).toBe(false);
    });
});

describe('parseEuro', () => {
    it.each([
        ['1.234,56', 123456],
        ['1234,5', 123450],
        ['1234.50', 123450],
        ['1.000', 100000],
        ['250 €', 25000],
        ['', 0],
        ['-12,30', -1230],
    ])('%s -> %i', (input, cents) => expect(parseEuro(input)).toBe(cents));

    it.each(['abc', '1,234,5', '12,345'])('lehnt %s ab', input => expect(parseEuro(input)).toBeNull());
});

describe('Planungen', () => {
    it('summiert Positionen', () => {
        expect(
            planTotal({
                positions: [
                    { id: 'a', label: 'A', amount: 1000 },
                    { id: 'b', label: 'B', amount: 250 },
                ],
            }),
        ).toBe(1250);
    });

    it('liest gespeicherte Daten robust', () => {
        const plan = parsePlan({
            year: 2027,
            costCenterNumber: '4000',
            positions: [{ id: 1, label: 'X', amount: 1.5 }],
        });
        expect(plan.status).toBe('draft');
        expect(plan.positions[0]).toMatchObject({ id: '1', amount: 0 });
        expect(() => parsePlan({ costCenterNumber: '4000' })).toThrow();
    });

    it('vereint Notizen ohne Verluste und respektiert Löschungen', () => {
        const note = (id: string, createdAt: string) => ({ id, text: id, authorId: 1, authorName: 'A', createdAt });
        const merged = mergeNotes([note('a', '2026-01-01'), note('b', '2026-01-02')], [note('c', '2026-01-03')], ['a']);
        expect(merged.map(item => item.id)).toEqual(['b', 'c']);
    });
});

describe('toCsv', () => {
    it('maskiert Trennzeichen und Anführungszeichen', () => {
        expect(toCsv([['a;b', 'c"d', 1]])).toBe('﻿"a;b";"c""d";1');
    });
});

describe('Filter der Gesamtübersicht', () => {
    const line = (groupId?: number, budgets: (number | null)[] = []) => ({
        number: '1',
        name: 'x',
        responsible: false,
        groupId,
        history: budgets.map((budget, i) => ({
            year: 2025 - i,
            periodId: i,
            costCenterId: i,
            budget,
            spent: 0,
            balance: 0,
        })),
    });

    it('erkennt relevante Kostenstellen', () => {
        expect(isBudgetRelevant(line(8))).toBe(true);
        expect(isBudgetRelevant(line(undefined, [null, 5000]))).toBe(true);
        expect(isBudgetRelevant(line(undefined, [null, 0]))).toBe(false);
    });

    it('erkennt Abweichungen über 10 %', () => {
        expect(exceedsChange(100000, 111000)).toBe(true);
        expect(exceedsChange(100000, 109000)).toBe(false);
        expect(exceedsChange(100000, 85000)).toBe(true);
        expect(exceedsChange(null, 5000)).toBe(true);
        expect(exceedsChange(100000, null)).toBe(false);
    });
});

describe('Budgetverantwortliche', () => {
    const line = (number: string, groupId: number, groupTitle: string) => ({
        number,
        name: `KST ${number}`,
        responsible: false,
        groupId,
        groupTitle,
        history: [],
    });

    it('fasst Kostenstellen je Person zusammen und zählt Status', () => {
        const plans = new Map([
            ['2027:4000', { status: 'submitted' } as never],
            ['2027:4010', { status: 'draft' } as never],
        ]);
        const result = collectResponsibles(
            [line('4000', 8, 'KiKi'), line('4010', 8, 'KiKi'), line('5000', 9, 'Jugend'), line('6000', 10, 'X')],
            new Map([
                [8, [1, 2]],
                [9, [1]],
            ]),
            new Map([
                [1, { id: 1, firstName: 'Anna', nickname: 'Anni', lastName: 'B', email: 'a@example.org' }],
                [2, { id: 2, firstName: 'Ben', nickname: ' ', lastName: 'C', email: null }],
            ]),
            plans,
            2027,
        );
        expect(result.map(person => person.name)).toEqual(['Anna B', 'Ben C']);
        expect(result.map(person => person.nickname)).toEqual(['Anni', 'Ben']);
        expect(result[0]).toMatchObject({ groups: ['KiKi', 'Jugend'], openCount: 1, draftCount: 1, submittedCount: 1 });
        expect(result[1]).toMatchObject({ email: '', costCenters: [{ number: '4000' }, { number: '4010' }] });
    });
});

describe('Entscheidungen', () => {
    const plan = parsePlan({
        year: 2027,
        costCenterNumber: '4000',
        status: 'submitted',
        positions: [
            { id: 'a', label: 'A', amount: 300000 },
            { id: 'b', label: 'B', amount: 200000 },
        ],
    });

    it('bewilligt ohne Angabe wie beantragt und lässt den Wunsch unverändert', () => {
        expect(approvedTotal(buildDecision(plan))).toBe(500000);
        const decision = buildDecision(plan, new Map([['b', 0]]), ' Grund ');
        expect([requestedTotal(decision), approvedTotal(decision), decision.reason]).toEqual([500000, 300000, 'Grund']);
        expect(planTotal(plan)).toBe(500000);
    });

    it('erkennt, wenn der Wunsch nach der Entscheidung geändert wurde', () => {
        const decision = buildDecision(plan, new Map([['a', 1]]));
        expect(decisionMatchesPlan(plan, decision)).toBe(true);
        expect(decisionMatchesPlan({ ...plan, positions: plan.positions.slice(1) }, decision)).toBe(false);
        const changed = plan.positions.map(position => ({ ...position, amount: 5 }));
        expect(decisionMatchesPlan({ ...plan, positions: changed }, decision)).toBe(false);
        expect(activeDecision({ ...plan, status: 'draft' }, decision)).toBeUndefined();
    });

    it('liest gespeicherte Entscheidungen und lehnt ungültige Beträge ab', () => {
        const decision = buildDecision(plan);
        expect(parseDecision(JSON.parse(JSON.stringify(decision)))).toEqual(decision);
        expect(() => parseDecision({ ...decision, positions: [{ id: 'a', requested: 1 }] })).toThrow();
    });

    it('filtert nach entschieden und noch nicht entschieden', () => {
        const line = { number: '4000', name: 'KiKi', responsible: false, groupId: 8, history: [] };
        const matches = (status: 'submitted' | 'decided', decided: boolean) =>
            matchesFilter(
                line,
                plan,
                { ...defaultFilter(), status },
                {},
                2027,
                decided ? buildDecision(plan) : undefined,
            );
        expect([matches('decided', true), matches('submitted', true)]).toEqual([true, false]);
        expect([matches('decided', false), matches('submitted', false)]).toEqual([false, true]);
    });

    it('nennt in der Mail Beträge und Begründung der entschiedenen Kostenstellen', () => {
        const line = (number: string) => ({ number, name: 'KiKi', responsible: false, groupId: 8, history: [] });
        const [person] = collectResponsibles(
            [line('4000'), line('4010')],
            new Map([[8, [1]]]),
            new Map([[1, { id: 1, firstName: 'Anna' }]]),
            new Map([
                ['2027:4000', plan],
                ['2027:4010', plan],
            ]),
            2027,
            new Map([['2027:4000', buildDecision(plan, new Map([['b', 120000]]), 'Grund')]]),
        );
        expect(decisionsText(person).replace(/\u00a0/g, ' ')).toBe(
            '– 4000 KiKi: beantragt 5.000,00 €, bewilligt 4.200,00 €\n   Begründung: Grund',
        );
    });
});

describe('Mailtext', () => {
    it('ersetzt bekannte Platzhalter und lässt unbekannte stehen', () => {
        expect(fillTemplate('Hallo {Vorname}, {jahr} {unbekannt}', { vorname: 'Anna', jahr: '2027' })).toBe(
            'Hallo Anna, 2027 {unbekannt}',
        );
    });

    it('wandelt Text sicher in HTML um', () => {
        expect(textToHtml('Hallo <b>\nZeile\n\nhttps://x.de/a?b=1&c=2')).toBe(
            '<p>Hallo &lt;b&gt;<br>Zeile</p><p><a href="https://x.de/a?b=1&amp;c=2">https://x.de/a?b=1&amp;c=2</a></p>',
        );
    });
});

describe('Zu planen und Filter', () => {
    const line = (number: string, groupId?: number, budget: number | null = null) => ({
        number,
        name: `KST ${number}`,
        responsible: false,
        groupId,
        groupTitle: groupId ? `Gruppe ${groupId}` : undefined,
        history: [{ year: 2026, periodId: 1, costCenterId: 1, budget, spent: 0, balance: 0 }],
    });

    it('nutzt die Einstellung vor dem Standard', () => {
        expect(isToPlan(line('1000'), {})).toBe(false);
        expect(isToPlan(line('1000'), { '1000': true })).toBe(true);
        expect(isToPlan(line('4000', 8), { '4000': false })).toBe(false);
    });

    it('liest Einstellungen robust und normalisiert Nummern', () => {
        expect(parseSettings({ kind: 'settings', scope: { '4.000': false, x: 'ja' } }).scope).toEqual({
            '4000': false,
        });
        expect(isSettings({ kind: 'settings' })).toBe(true);
        expect(isSettings({ year: 2027 })).toBe(false);
    });

    it('filtert nach Planungsumfang, Status, Gruppe und Suche', () => {
        const filter = { ...defaultFilter() };
        expect(matchesFilter(line('1000'), undefined, filter, {}, 2027)).toBe(false);
        expect(matchesFilter(line('1000'), undefined, { ...filter, scope: 'notToPlan' }, {}, 2027)).toBe(true);
        expect(matchesFilter(line('4000', 8), undefined, { ...filter, status: 'submitted' }, {}, 2027)).toBe(false);
        expect(matchesFilter(line('4000', 8), undefined, { ...filter, group: NO_GROUP }, {}, 2027)).toBe(false);
        expect(matchesFilter(line('4000', 8), undefined, { ...filter, group: 'Gruppe 8' }, {}, 2027)).toBe(true);
        expect(matchesFilter(line('4000', 8), undefined, { ...filter, search: 'gruppe 8' }, {}, 2027)).toBe(true);
        expect(matchesFilter(line('4000', 8), undefined, { ...filter, search: 'xyz' }, {}, 2027)).toBe(false);
    });
});

describe('Gruppen einrichten', () => {
    const member = (personId: number, title: string, role: number, value?: string) => ({
        personId,
        groupTypeRoleId: role,
        person: { title },
        fields: value === undefined ? [] : [{ id: 333, name: 'Budgetverantwortung', value }],
    });
    const roles = [
        { groupTypeRoleId: 16, name: 'Leiter', isLeader: true },
        { groupTypeRoleId: 15, name: 'Mitarbeiter', isLeader: false },
    ];

    it('sortiert Leiter zuerst und übernimmt den aktuellen Stand', () => {
        const sorted = sortMembersForSelection(
            [member(1, 'Zora', 15, '1'), member(2, 'Bert', 16, '0'), member(3, 'Anna', 15, '0')],
            roles,
        );
        expect(sorted.map(item => [item.name, item.isLeader, item.responsible])).toEqual([
            ['Bert', true, false],
            ['Anna', false, false],
            ['Zora', false, true],
        ]);
        expect(sorted[0].roleName).toBe('Leiter');
    });

    it('findet die Feld-ID der Gruppe', () => {
        expect(budgetFieldId([member(1, 'A', 15, '0')])).toBe(333);
        expect(budgetFieldId([member(1, 'A', 15)])).toBeUndefined();
    });
});
