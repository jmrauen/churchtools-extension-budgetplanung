// Ersatz für @churchtools/churchtools-client im Demo-Modus (npm run dev:demo).
// Alle Daten sind erfunden und liegen nur im Arbeitsspeicher des Browsers.

type Value = { id: number; dataCategoryId: number; value: string };

const group = { title: 'Kinderkirche - Leitung', domainIdentifier: '8' };
const youth = { title: 'Jugend - Leitung', domainIdentifier: '9' };
const tech = { title: 'Technik-Team', domainIdentifier: '10' };
const center = (
    id: number,
    number: string,
    name: string,
    periodId: number,
    budget: number,
    spent: number,
    g: typeof group | null = group,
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

const Y = new Date().getFullYear();
type DemoPosition = { label: string; amount: number; comment?: string };
const plan = (number: string, name: string, status: string, positions: DemoPosition[], notes: string[] = []) =>
    JSON.stringify({
        schema: 1,
        year: Y + 1,
        costCenterNumber: number,
        costCenterName: name,
        status,
        positions: positions.map((position, index) => ({ id: `p-${number}-${index}`, ...position })),
        notes: notes.map((text, index) => ({
            id: `n-${number}-${index}`,
            authorId: 2,
            authorName: 'Anna Beispiel',
            text,
            createdAt: new Date().toISOString(),
        })),
        updatedAt: new Date().toISOString(),
        updatedByName: 'Demo',
    });

const values: Value[] = [
    {
        id: 1,
        dataCategoryId: 1,
        value: plan('5000', 'Jugendarbeit', 'submitted', [
            { label: 'Jugendfreizeit (Zuschuss)', amount: 90000, comment: 'ca. 30 Teilnehmende' },
            { label: 'Material & Verpflegung Jugendabende', amount: 55000 },
            { label: 'Schulungen Mitarbeitende', amount: 35000 },
        ]),
    },
    {
        id: 2,
        dataCategoryId: 1,
        value: plan(
            '4000',
            'Kinderkirche allgemein',
            'draft',
            [
                { label: 'Bastelmaterial', amount: 80000 },
                { label: 'Kinderbibeln und Lehrmaterial', amount: 60000 },
                { label: 'Mitarbeiterdank', amount: 40000 },
            ],
            ['Bitte die Kosten für das Sommerfest noch ergänzen.'],
        ),
    },
    {
        id: 3,
        dataCategoryId: 1,
        value: plan('6000', 'Gottesdienst & Technik', 'submitted', [
            { label: 'Ersatz Funkmikrofone', amount: 120000, comment: 'Zwei Geräte sind defekt' },
            { label: 'Lizenzen (CCLI, Streaming)', amount: 45000 },
        ]),
    },
    {
        id: 4,
        dataCategoryId: 1,
        value: plan('5090', 'Teilnehmerbeiträge Freizeit', 'submitted', [
            {
                label: 'Teilnehmerbeiträge Jugendfreizeit',
                amount: -90000,
                comment: '30 × 300 € abzüglich Ermäßigungen',
            },
        ]),
    },
    {
        id: 5,
        dataCategoryId: 1,
        value: plan('4010', 'Abenteurer', 'submitted', [
            { label: 'Material Gruppenstunden', amount: 30000 },
            { label: 'Zeltlager', amount: 25000, comment: 'Zuschuss für 12 Kinder' },
        ]),
    },
    {
        id: 6,
        dataCategoryId: 2,
        value: JSON.stringify({
            kind: 'decision',
            schema: 1,
            year: Y + 1,
            costCenterNumber: '4010',
            positions: [
                { id: 'p-4010-0', label: 'Material Gruppenstunden', requested: 30000, approved: 30000 },
                { id: 'p-4010-1', label: 'Zeltlager', requested: 25000, approved: 15000 },
            ],
            reason: 'Beim Zeltlager rechnen wir mit einem Zuschuss der Stadt.',
            publishedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedByName: 'Demo Benutzer',
        }),
    },
];
let nextId = values.length + 1;

const data: Record<string, unknown> = {
    '/whoami': { id: 1, firstName: 'Demo', lastName: 'Benutzer' },
    '/finance/accountingperiods': [
        { id: 10, startDate: `${Y - 2}-01-01`, endDate: `${Y - 2}-12-31`, isClosed: true },
        { id: 11, startDate: `${Y - 1}-01-01`, endDate: `${Y - 1}-12-31`, isClosed: true },
        { id: 15, startDate: `${Y}-01-01`, endDate: `${Y}-12-31`, isClosed: false },
    ],
    '/finance/costcenters': [
        center(1, '4.000', 'Kinderkirche allgemein', 10, 200000, 204519),
        center(2, '4000', 'Kinderkirche allgemein', 11, 200000, 300101),
        center(3, '4000', 'Kinderkirche allgemein', 15, 250000, 286848),
        center(4, '4010', 'Abenteurer', 15, 30000, 7323),
        center(5, '5000', 'Jugendarbeit', 15, 160000, 121000, youth),
        center(6, '5010', 'Teenkreis', 15, 45000, 38210, youth),
        center(7, '6000', 'Gottesdienst & Technik', 15, 150000, 162400, tech),
        center(8, '6010', 'Musik', 15, 80000, 54300, tech),
        center(9, '5090', 'Teilnehmerbeiträge Freizeit', 15, 0, -84000, youth),
        center(10, '6090', 'Kollekten Gottesdienst', 15, -1200000, -1250000, tech),
        center(11, '7000', 'Gebäude & Hausmeisterei', 15, 50000, 42000, null),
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
    '/groups/10/members?limit=100&page=1': [
        {
            personId: 2,
            groupTypeRoleId: 16,
            person: { title: 'Anna Beispiel' },
            fields: [{ id: 336, name: 'Budgetverantwortung', value: '1' }],
        },
    ],
    '/groups/10/roles': [
        { groupTypeRoleId: 16, name: 'Leiter', isLeader: true },
        { groupTypeRoleId: 15, name: 'Mitarbeiter', isLeader: false },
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
        churchcore: { 'administer persons': true },
    },
    '/permissions/definitions?scope=all': {
        modules: [{ key: 'budgetplanung', permissions: [{ authId: 2110, key: 'view' }] }],
    },
    '/permissions/global/auths/2110/persons?limit=100&page=1': {
        selections: [{ dataId: null, personIds: [1, 2] }],
        meta: { total: 2, page: 1, limit: 100 },
    },
    '/custommodules/budgetplanung': { id: 1 },
    '/custommodules/1/customdatacategories': [
        { id: 1, shorty: 'budgetplans', name: 'Budgetplanungen' },
        { id: 2, shorty: 'budgetsettings', name: 'Budgetplanung – Einstellungen' },
    ],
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
