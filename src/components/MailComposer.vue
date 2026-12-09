<script setup lang="ts">
import { computed, defineEmits, defineProps, ref } from 'vue';
import { errorMessage, extensionUrl, sendMail } from '../api';
import { fillTemplate, textToHtml, type ResponsiblePerson } from '../domain';

const props = defineProps<{ recipients: ResponsiblePerson[]; year: number }>();
const emit = defineEmits<{ close: [] }>();

const statusText = { open: 'noch offen', draft: 'Entwurf', submitted: 'eingereicht' } as const;

const subject = ref(`Budgetplanung ${props.year}`);
const body = ref(
    `Hallo {vorname},

die Budgetplanung für {jahr} hat begonnen. Du bist für folgende Kostenstellen verantwortlich:
{kostenstellen}

Bitte trage deine Planung ein und reiche sie ein:
{link}

Vielen Dank!`,
);

const valuesFor = (person: ResponsiblePerson) => ({
    vorname: person.firstName || person.name,
    name: person.name,
    jahr: String(props.year),
    link: extensionUrl(),
    kostenstellen: person.costCenters
        .map(center => `– ${center.number} ${center.name} (${statusText[center.status]})`)
        .join('\n'),
});

const withEmail = computed(() => props.recipients.filter(person => person.email));
const withoutEmail = computed(() => props.recipients.filter(person => !person.email));
const previewPerson = computed(() => withEmail.value[0]);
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
                <code>{vorname}</code>, <code>{name}</code>, <code>{kostenstellen}</code>, <code>{jahr}</code>,
                <code>{link}</code>. Die Mail wird über ChurchTools in deinem Namen verschickt.
            </p>
            <p v-if="withoutEmail.length" class="bp-alert warning">
                Ohne E-Mail-Adresse, bekommen daher keine Mail:
                {{ withoutEmail.map(person => person.name).join(', ') }}
            </p>

            <div class="bp-mail-grid">
                <div class="bp-mail-form">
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
                    <span class="bp-muted bp-small">Vorschau für {{ previewPerson.name }}</span>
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
