<script setup lang="ts">
import { computed, defineModel, defineProps } from 'vue';
import { defaultFilter, NO_GROUP, type LineFilter } from '../domain';

const filter = defineModel<LineFilter>({ required: true });
const props = defineProps<{
    groups: string[];
    compact?: boolean;
    shown: number;
    total: number;
    /** Filter nach fehlenden Budgetverantwortlichen anbieten (nur Übersicht). */
    responsibleFilter?: boolean;
}>();

const active = computed(() => JSON.stringify(filter.value) !== JSON.stringify(defaultFilter()));
const update = (patch: Partial<LineFilter>) => (filter.value = { ...filter.value, ...patch });
</script>

<template>
    <div class="bp-filterbar" :class="{ compact: props.compact }">
        <div class="bp-filters">
            <input
                aria-label="Suchen"
                placeholder="Nummer, Name oder Gruppe …"
                type="search"
                :value="filter.search"
                @input="update({ search: ($event.target as HTMLInputElement).value })"
            />
            <select
                aria-label="Zu planen"
                :value="filter.scope"
                @change="update({ scope: ($event.target as HTMLSelectElement).value as LineFilter['scope'] })"
            >
                <option value="toPlan">Nur zu planende</option>
                <option value="notToPlan">Nicht zu planende</option>
                <option value="all">Alle Kostenstellen</option>
            </select>
            <select
                aria-label="Status"
                :value="filter.status"
                @change="update({ status: ($event.target as HTMLSelectElement).value as LineFilter['status'] })"
            >
                <option value="">Alle Status</option>
                <option value="open">Offen</option>
                <option value="draft">Entwurf</option>
                <option value="submitted">Eingereicht, nicht entschieden</option>
                <option value="decided">Entschieden</option>
            </select>
            <select
                aria-label="Gruppe"
                :value="filter.group"
                @change="update({ group: ($event.target as HTMLSelectElement).value })"
            >
                <option value="">Alle Gruppen</option>
                <option v-for="title in groups" :key="title" :value="title">{{ title }}</option>
                <option :value="NO_GROUP">Ohne Gruppe</option>
            </select>
            <select
                v-if="props.responsibleFilter"
                aria-label="Budgetverantwortliche"
                :value="filter.responsible"
                @change="
                    update({ responsible: ($event.target as HTMLSelectElement).value as LineFilter['responsible'] })
                "
            >
                <option value="">Alle Verantwortlichen</option>
                <option value="missing">Ohne Budgetverantwortliche</option>
                <option value="noGroup">Ohne Gruppe</option>
                <option value="noResponsible">Gruppe ohne Budgetverantwortung</option>
            </select>
            <label class="bp-check">
                <input
                    :checked="filter.onlyChanges"
                    type="checkbox"
                    @change="update({ onlyChanges: ($event.target as HTMLInputElement).checked })"
                />
                Nur Abweichungen über 10 %
            </label>
        </div>
        <p class="bp-filter-info bp-muted bp-small">
            {{ shown }} von {{ total }} Kostenstellen
            <button v-if="active" class="bp-link-btn" type="button" @click="filter = defaultFilter()">
                Filter zurücksetzen
            </button>
        </p>
    </div>
</template>
