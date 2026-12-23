<script setup lang="ts">
import { defineProps, ref } from 'vue';
import { deletePlan, errorMessage } from '../api';
import type { StoredPlan } from '../domain';

const props = defineProps<{
    plan: StoredPlan;
    label?: string;
    /** Prop statt Event: Vue verwirft Events, wenn während des Speicherns die Ansicht gewechselt wurde. */
    onDeleted?: (plan: StoredPlan) => void;
}>();

const confirming = ref(false);
const busy = ref(false);
const error = ref('');

async function confirmDelete() {
    busy.value = true;
    error.value = '';
    try {
        await deletePlan(props.plan);
        props.onDeleted?.(props.plan);
    } catch (cause) {
        error.value = errorMessage(cause, 'Löschen fehlgeschlagen.');
        confirming.value = false;
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <span class="bp-delete">
        <button v-if="!confirming" class="bp-btn danger-soft" type="button" @click="confirming = true">
            {{ label ?? 'Löschen' }}
        </button>
        <template v-else>
            <span class="bp-small">Mit allen Notizen endgültig löschen?</span>
            <button class="bp-btn danger" :disabled="busy" type="button" @click="confirmDelete">Ja, löschen</button>
            <button class="bp-btn" :disabled="busy" type="button" @click="confirming = false">Abbrechen</button>
        </template>
        <span v-if="error" class="bp-small negative">{{ error }}</span>
    </span>
</template>
