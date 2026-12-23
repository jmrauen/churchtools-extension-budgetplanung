<script setup lang="ts">
import { computed, defineEmits, defineProps, ref } from 'vue';
import { errorMessage, extensionUrl, sendMail } from '../api';
import { decisionsText, fillTemplate, textToHtml, type ResponsiblePerson } from '../domain';

const props = defineProps<{ recipients: ResponsiblePerson[]; year: number }>();
const emit = defineEmits<{ close: [] }>();

const statusText = { open: 'noch offen', draft: 'Entwurf', submitted: 'eingereicht' } as const;

const templates = {
    start: {
        subject: `Budgetplanung ${props.year}`,
        body: `Hallo {spitzname},

die Budgetplanung für {jahr} hat begonnen. Du bist für folgende Kostenstellen verantwortlich:
{kostenstellen}

Bitte trage deine Planung ein und reiche sie ein:
{link}

Vielen Dank!`,
    },
    decisions: {
        subject: `Dein Budget für ${props.year}`,
        body: `Hallo {spitzname},

vielen Dank für deine Budgetplanung für {jahr}. Das Leitungsteam hat über die Budgets entschieden:

{entscheidungen}

Die Einzelheiten findest du hier:
{link}

Bei Fragen melde dich gern.`,
    },
};
type TemplateKey = keyof typeof templates;
const hasDecision = (person: ResponsiblePerson) => person.costCenters.some(center => center.decision);
const template = ref<TemplateKey>(props.recipients.some(hasDecision) ? 'decisions' : 'start');
const subject = ref(templates[template.value].subject);
const body = ref(templates[template.value].body);
function applyTemplate(key: TemplateKey) {
    template.value = key;
    subject.value = templates[key].subject;
    body.value = templates[key].body;
    confirming.value = false;
}

const valuesFor = (person: ResponsiblePerson) => ({
    spitzname: person.nickname || person.name,
    vorname: person.firstName || person.name,
    name: person.name,
    jahr: String(props.year),
    link: extensionUrl(),
    kostenstellen: person.costCenters
        .map(center => `– ${center.number} ${center.name} (${statusText[center.status]})`)
        .join('\n'),
    entscheidungen: decisionsText(person),
});

// Mit {entscheidungen} im Text nur an Personen, für die es eine Entscheidung gibt.
const aboutDecisions = computed(() => /\{entscheidungen\}/i.test(subject.value + body.value));
const withEmail = computed(() =>
    props.recipients.filter(person => person.email && (!aboutDecisions.value || hasDecision(person))),
);
const withoutDecision = computed(() =>
    aboutDecisions.value ? props.recipients.filter(person => person.email && !hasDecision(person)) : [],
);
const withoutEmail = computed(() => props.recipients.filter(person => !person.email));
// Vorschau: jede Mail einzeln ansehen. Gemerkt wird die Person, falls sich die Empfänger ändern.
const previewId = ref<number>();
const previewIndex = computed(() =>
    Math.max(
        0,
        withEmail.value.findIndex(person => person.id === previewId.value),
    ),
);
const previewPerson = computed(() => withEmail.value[previewIndex.value]);
const stepPreview = (offset: number) => (previewId.value = withEmail.value[previewIndex.value + offset]?.id);
const preview = computed(() => (previewPerson.value ? fillTemplate(body.value, valuesFor(previewPerson.value)) : ''));

const confirming = ref(false);
const sending = ref(false);
const sent = ref(0);
const failed = ref<{ name: string; message: string }[]>([]);
const done = ref(false);

async function send() {
    sending.value = true;
    sent.value = 0;
    failed.value = [];
    // Einzeln versenden, damit jede Person ihren eigenen Text mit ihren Kostenstellen bekommt.
    for (const person of withEmail.value) {
        const values = valuesFor(person);
        try {
            await sendMail(
                [person.id],
                fillTemplate(subject.value, values),
                textToHtml(fillTemplate(body.value, values)),
            );
            sent.value += 1;
        } catch (error) {
            failed.value.push({ name: person.name, message: errorMessage(error, 'Versand fehlgeschlagen') });
        }
    }
    sending.value = false;
    confirming.value = false;
    done.value = true;
}
</script>

<template>
    <div class="bp-card bp-mail">
        <div class="bp-section-head">
            <h3>E-Mail an {{ withEmail.length }} {{ withEmail.length === 1 ? 'Person' : 'Personen' }}</h3>
            <button class="bp-btn" :disabled="sending" type="button" @click="emit('close')">
                {{ done ? 'Schließen' : 'Abbrechen' }}
            </button>
        </div>

        <template v-if="!done">
            <p class="bp-help">
                Jede Person bekommt eine eigene Mail. Die Platzhalter werden pro Person ersetzt:
                <code>{spitzname}</code> (ohne Spitzname der Vorname), <code>{vorname}</code>, <code>{name}</code>,
                <code>{kostenstellen}</code>, <code>{entscheidungen}</code>, <code>{jahr}</code>, <code>{link}</code>.
                Die Mail wird über ChurchTools in deinem Namen verschickt.
            </p>
            <p v-if="withoutEmail.length" class="bp-alert warning">
                Ohne E-Mail-Adresse, bekommen daher keine Mail:
                {{ withoutEmail.map(person => person.name).join(', ') }}
            </p>
            <p v-if="withoutDecision.length" class="bp-alert warning">
                Ohne Entscheidung, bekommen daher keine Mail:
                {{ withoutDecision.map(person => person.name).join(', ') }}
            </p>

            <div class="bp-mail-grid">
                <div class="bp-mail-form">
                    <label class="bp-label">
                        Vorlage
                        <select
                            :disabled="sending"
                            :value="template"
                            @change="applyTemplate(($event.target as HTMLSelectElement).value as TemplateKey)"
                        >
                            <option value="start">Planung starten</option>
                            <option value="decisions">Entscheidungen mitteilen</option>
                        </select>
                    </label>
                    <label class="bp-label">
                        Betreff
                        <input v-model="subject" :disabled="sending" />
                    </label>
                    <label class="bp-label">
                        Text
                        <textarea v-model="body" :disabled="sending" rows="12" />
                    </label>
                </div>
                <div v-if="previewPerson" class="bp-mail-preview">
                    <div class="bp-mail-preview-nav">
                        <button
                            aria-label="Vorherige Mail"
                            class="bp-btn"
                            :disabled="previewIndex === 0"
                            type="button"
                            @click="stepPreview(-1)"
                        >
                            ‹
                        </button>
                        <select
                            aria-label="Vorschau für"
                            :value="previewPerson.id"
                            @change="previewId = Number(($event.target as HTMLSelectElement).value)"
                        >
                            <option v-for="person in withEmail" :key="person.id" :value="person.id">
                                {{ person.name }}
                            </option>
                        </select>
                        <button
                            aria-label="Nächste Mail"
                            class="bp-btn"
                            :disabled="previewIndex >= withEmail.length - 1"
                            type="button"
                            @click="stepPreview(1)"
                        >
                            ›
                        </button>
                    </div>
                    <span class="bp-muted bp-small"
                        >Mail {{ previewIndex + 1 }} von {{ withEmail.length }} an {{ previewPerson.email }}</span
                    >
                    <strong>{{ fillTemplate(subject, valuesFor(previewPerson)) }}</strong>
                    <div class="bp-mail-preview-body">{{ preview }}</div>
                </div>
            </div>

            <div class="bp-actions">
                <span class="bp-spacer" />
                <template v-if="!confirming">
                    <button
                        class="bp-btn primary"
                        :disabled="!withEmail.length || !subject.trim() || !body.trim()"
                        type="button"
                        @click="confirming = true"
                    >
                        Senden …
                    </button>
                </template>
                <template v-else>
                    <span class="bp-small">
                        {{
                            sending
                                ? `Sende ${sent + failed.length + 1} von ${withEmail.length} …`
                                : `Jetzt wirklich an ${withEmail.length} ${withEmail.length === 1 ? 'Person' : 'Personen'} senden?`
                        }}
                    </span>
                    <button class="bp-btn primary" :disabled="sending" type="button" @click="send">Ja, senden</button>
                    <button class="bp-btn" :disabled="sending" type="button" @click="confirming = false">
                        Abbrechen
                    </button>
                </template>
            </div>
        </template>

        <template v-else>
            <p class="bp-alert" :class="failed.length ? 'warning' : 'success'">
                {{ sent }} {{ sent === 1 ? 'Mail wurde' : 'Mails wurden' }} an ChurchTools zum Versand übergeben.
                <template v-if="failed.length"> {{ failed.length }} fehlgeschlagen.</template>
            </p>
            <ul v-if="failed.length" class="bp-small">
                <li v-for="item in failed" :key="item.name">{{ item.name }}: {{ item.message }}</li>
            </ul>
        </template>
    </div>
</template>
