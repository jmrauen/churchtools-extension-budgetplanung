<script setup lang="ts">
import { computed, defineProps, ref, watch, withDefaults } from 'vue';

const props = withDefaults(
    defineProps<{
        label: string;
        imageUrl?: string | null;
        initials?: string;
        color?: string;
        size?: number;
        round?: boolean;
    }>(),
    { imageUrl: undefined, initials: undefined, color: undefined, size: 28, round: true },
);

// ChurchTools-Farbschlüssel → Hintergrund/Text. Unbekannte Farben bekommen eine stabile Farbe aus dem Namen.
const palette: Record<string, [string, string]> = {
    basic: ['#e5e7eb', '#374151'],
    gray: ['#e5e7eb', '#374151'],
    red: ['#fde2e2', '#b91c1c'],
    orange: ['#ffedd5', '#c2410c'],
    amber: ['#fef3c7', '#b45309'],
    yellow: ['#fef9c3', '#a16207'],
    lime: ['#ecfccb', '#4d7c0f'],
    green: ['#dcfce7', '#15803d'],
    emerald: ['#d1fae5', '#047857'],
    teal: ['#ccfbf1', '#0f766e'],
    cyan: ['#cffafe', '#0e7490'],
    sky: ['#e0f2fe', '#0369a1'],
    blue: ['#dbeafe', '#1d4ed8'],
    indigo: ['#e0e7ff', '#4338ca'],
    violet: ['#ede9fe', '#6d28d9'],
    purple: ['#f3e8ff', '#7e22ce'],
    fuchsia: ['#fae8ff', '#a21caf'],
    pink: ['#fce7f3', '#be185d'],
    rose: ['#ffe4e6', '#be123c'],
};
const keys = Object.keys(palette).filter(key => !['basic', 'gray'].includes(key));

const colors = computed(() => {
    if (props.color && palette[props.color]) return palette[props.color];
    let hash = 0;
    for (const char of props.label) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return palette[keys[hash % keys.length]];
});
const text = computed(
    () =>
        props.initials ||
        props.label
            .split(/[\s\-–]+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(part => part[0]?.toUpperCase())
            .join('') ||
        '?',
);

// Bricht das Bild (z. B. fehlende Berechtigung), werden stattdessen die Initialen gezeigt.
const failed = ref(false);
watch(
    () => props.imageUrl,
    () => (failed.value = false),
);
</script>

<template>
    <span
        :aria-label="label"
        class="bp-avatar"
        :class="{ square: !round }"
        role="img"
        :style="{
            width: `${size}px`,
            height: `${size}px`,
            fontSize: `${Math.round(size * 0.42)}px`,
            background: imageUrl && !failed ? undefined : colors[0],
            color: colors[1],
        }"
        :title="label"
    >
        <img v-if="imageUrl && !failed" alt="" :src="imageUrl" @error="failed = true" />
        <template v-else>{{ text }}</template>
    </span>
</template>
