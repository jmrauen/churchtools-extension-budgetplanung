<script setup lang="ts">
import { computed, defineProps } from 'vue';
import { approvedTotal, formatCents, requestedTotal, type Decision, type Plan } from '../domain';

/** Veröffentlichte Entscheidung aus Sicht der Budgetverantwortlichen. */
const props = defineProps<{ decision: Decision; plan: Plan; year: number }>();

const comments = computed(() => new Map(props.plan.positions.map(position => [position.id, position.comment])));
const requested = computed(() => requestedTotal(props.decision));
const approved = computed(() => approvedTotal(props.decision));
const unchanged = computed(() => props.decision.positions.every(position => position.approved === position.requested));
</script>

<template>
    <div class="bp-decision-result">
        <div class="bp-total">
            <div class="bp-total-row">
                <span>Bewilligtes Budget {{ year }}</span>
                <strong>{{ formatCents(approved) }}</strong>
            </div>
            <p class="bp-muted">
                {{ unchanged ? 'Bewilligt wie beantragt.' : `Beantragt waren ${formatCents(requested)}.` }}
            </p>
        </div>
        <div v-if="decision.reason" class="bp-decision-reason">
            <strong>Begründung</strong>
            <p class="bp-note-text">{{ decision.reason }}</p>
        </div>
        <table class="bp-table bp-decision-table">
            <thead>
                <tr>
                    <th>Wofür?</th>
                    <th class="num">Beantragt</th>
                    <th class="num">Bewilligt</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="position in decision.positions" :key="position.id">
                    <td>
                        {{ position.label || 'Ohne Bezeichnung' }}
                        <div v-if="comments.get(position.id)" class="bp-sub">{{ comments.get(position.id) }}</div>
                    </td>
                    <td class="num">{{ formatCents(position.requested) }}</td>
                    <td class="num" :class="{ 'bp-changed': position.approved !== position.requested }">
                        {{ formatCents(position.approved) }}
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>
