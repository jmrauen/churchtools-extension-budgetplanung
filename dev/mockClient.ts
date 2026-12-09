// Ersatz für @churchtools/churchtools-client im Demo-Modus (npm run dev:demo).
// Alle Daten sind erfunden und liegen nur im Arbeitsspeicher des Browsers.

type Value = { id: number; dataCategoryId: number; value: string };

const group = { title: 'Kinderkirche - Leitung', domainIdentifier: '8' };
const youth = { title: 'Jugend - Leitung', domainIdentifier: '9' };
const center = (
    id: number,
    number: string,
    name: string,
    periodId: number,
    budget: number,
    spent: number,
    g = group,
) => ({
    id,
    number,
    name,
    budget,
    budgetSpent: spent,
    budgetBalance: budget - spent,
    accountingPeriodId: periodId,
    group: g,
});

const plan = (number: string, name: string, status: string, amount: number) =>
    JSON.stringify({
        schema: 1,
        year: new Date().getFullYear() + 1,
        costCenterNumber: number,
        costCenterName: name,
        status,
        positions: [{ id: `p-${number}`, label: 'Material', amount }],
        notes: [],
        updatedAt: new Date().toISOString(),
        updatedByName: 'Demo',
    });

const values: Value[] = [{ id: 1, dataCategoryId: 1, value: plan('5000', 'Jugendarbeit', 'submitted', 180000) }];
let nextId = 2;

const data: Record<string, unknown> = {
    '/whoami': { id: 1, firstName: 'Demo', lastName: 'Benutzer' },
    '/finance/accountingperiods': [
        { id: 10, startDate: '2023-01-01', endDate: '2023-12-31', isClosed: true },
        { id: 11, startDate: '2024-01-01', endDate: '2024-12-31', isClosed: true },
        { id: 15, startDate: '2025-01-01', endDate: '2025-12-31', isClosed: false },
    ],
    '/finance/costcenters': [
        center(1, '4.000', 'Kinderkirche allgemein', 10, 200000, 204519),
        center(2, '4000', 'Kinderkirche allgemein', 11, 200000, 300101),
        center(3, '4000', 'Kinderkirche allgemein', 15, 250000, 286848),
        center(4, '4010', 'Abenteurer', 15, 30000, 7323),
        center(5, '5000', 'Jugendarbeit', 15, 160000, 121000, youth),
    ],
    // Eigene Mitgliedschaften: Budgetverantwortung nur in Gruppe 8.
    '/persons/1/groups': [
        {
            personId: 1,
            group: { domainIdentifier: '8' },
            fields: [{ id: 330, name: 'Budgetverantwortung', value: '1' }],
        },
        {
            personId: 1,
            group: { domainIdentifier: '9' },
            fields: [{ id: 333, name: 'Budgetverantwortung', value: '0' }],
        },
    ],
    '/groups/8/members?limit=100&page=1': [
        {
            personId: 1,
            groupTypeRoleId: 16,
            person: { title: 'Demo Benutzer' },
            fields: [{ id: 330, name: 'Budgetverantwortung', value: '1' }],
        },
        {
            personId: 2,
            groupTypeRoleId: 15,
            person: { title: 'Anna Beispiel' },
            fields: [{ id: 330, name: 'Budgetverantwortung', value: '1' }],
        },
        {
            personId: 4,
            groupTypeRoleId: 15,
            person: { title: 'Carl Mitglied' },
            fields: [{ id: 330, name: 'Budgetverantwortung', value: '0' }],
        },
    ],
    // Gruppe 9 hat das Feld nicht – zum Ausprobieren von „Gruppen einrichten".
    '/groups/9/members?limit=100&page=1': [
        { personId: 3, groupTypeRoleId: 16, person: { title: 'Ben Ohnemail' }, fields: [] },
        { personId: 4, groupTypeRoleId: 15, person: { title: 'Carl Mitglied' }, fields: [] },
    ],
    '/groups/8/roles': [
        { groupTypeRoleId: 16, name: 'Leiter', isLeader: true },
        { groupTypeRoleId: 15, name: 'Mitarbeiter', isLeader: false },
    ],
    '/groups/9/roles': [
        { groupTypeRoleId: 16, name: 'Leiter', isLeader: true },
        { groupTypeRoleId: 15, name: 'Mitarbeiter', isLeader: false },
    ],
    // Demo als Finanz-Team, damit „Übersicht" und „Verantwortliche" sichtbar sind.
    '/permissions/global': {
        finance: { 'edit accounting period': [15], 'edit masterdata': true },
        churchdb: { 'administer persons': true },
    },
    '/permissions/definitions?scope=all': {
        modules: [{ key: 'budgetplanung', permissions: [{ authId: 2110, key: 'view' }] }],
    },
    '/permissions/global/auths/2110/persons?limit=100&page=1': {
        selections: [{ dataId: null, personIds: [1, 2] }],
        meta: { total: 2, page: 1, limit: 100 },
    },
    '/custommodules/budgetplanung': { id: 1 },
    '/custommodules/1/customdatacategories': [{ id: 1, shorty: 'budgetplans', name: 'Budgetplanungen' }],
};

const idFromPath = (path: string) => Number(path.split('/').pop());
const delay = () => new Promise(resolve => setTimeout(resolve, 150));

export const churchtoolsClient = {
    setBaseUrl() {},
    async get<T>(path: string): Promise<T> {
        await delay();
        const valuesMatch = path.match(/customdatacategories\/(\d+)\/customdatavalues$/);
        if (valuesMatch)
            return structuredClone(values.filter(value => value.dataCategoryId === Number(valuesMatch[1]))) as T;
        if (path.startsWith('/persons?'))
            return [
                { id: 1, firstName: 'Demo', lastName: 'Benutzer', email: 'demo@example.org' },
                { id: 2, firstName: 'Anna', lastName: 'Beispiel', email: 'anna@example.org' },
                { id: 3, firstName: 'Ben', lastName: 'Ohnemail', email: '' },
            ] as T;
        if (!(path in data)) throw new Error(`Demo: keine Daten für ${path}`);
        return structuredClone(data[path]) as T;
    },
    async post<T>(path: string, body: { dataCategoryId: number; value: string }): Promise<T> {
        await delay();
        if (path.endsWith('/customdatacategories')) {
            const categories = data['/custommodules/1/customdatacategories'] as { id: number; shorty: string }[];
            const category = { ...(body as unknown as { shorty: string; name: string }), id: categories.length + 1 };
            categories.push(category);
            return category as T;
        }
        const fieldMatch = path.match(/^\/groups\/(\d+)\/memberfields\/group$/);
        if (fieldMatch) {
            // Feld in allen Mitgliedschaften der Gruppe ergänzen.
            const members = data[`/groups/${fieldMatch[1]}/members?limit=100&page=1`] as {
                fields: { id: number; name: string; value: string }[];
            }[];
            for (const member of members ?? [])
                member.fields.push({ id: 900, name: 'Budgetverantwortung', value: '0' });
            return { id: 900 } as T;
        }
        const categoryId = Number(
            path.match(/customdatacategories\/(\d+)\/customdatavalues$/)?.[1] ?? body.dataCategoryId,
        );
        const value = { ...body, dataCategoryId: categoryId, id: nextId++ };
        values.push(value);
        return value as T;
    },
    async put<T>(path: string, body: { value: string }): Promise<T> {
        await delay();
        const row = values.find(item => item.id === idFromPath(path));
        if (row) row.value = body.value;
        return body as T;
    },
    async patch<T>(path: string, body: { fields?: Record<string, boolean> }): Promise<T> {
        await delay();
        const match = path.match(/^\/groups\/(\d+)\/members\/(\d+)$/);
        const members = match
            ? (data[`/groups/${match[1]}/members?limit=100&page=1`] as {
                  personId: number;
                  fields: { id: number; value: string }[];
              }[])
            : [];
        const member = members?.find(item => item.personId === Number(match?.[2]));
        for (const [id, value] of Object.entries(body.fields ?? {})) {
            const field = member?.fields.find(item => item.id === Number(id));
            if (field) field.value = value ? '1' : '0';
        }
        return {} as T;
    },
    async oldApi(module: string, func: string, params: Record<string, string>) {
        await delay();
        console.info('[Demo] Mail nicht wirklich versendet:', module, func, params);
    },
    async deleteApi(path: string) {
        await delay();
        const index = values.findIndex(item => item.id === idFromPath(path));
        if (index >= 0) values.splice(index, 1);
    },
};
