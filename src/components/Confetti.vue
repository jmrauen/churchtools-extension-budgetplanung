<script setup lang="ts">
import { defineExpose, onBeforeUnmount, ref } from 'vue';

// Kurzer Konfetti-Regen als Dankeschön. Wird bei „weniger Bewegung“ per CSS ausgeblendet.
const colors = ['#2563eb', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#ef4444', '#06b6d4'];
type Piece = { id: number; left: number; delay: number; duration: number; color: string; size: number; turn: number };
const pieces = ref<Piece[]>([]);
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 0;

function burst() {
    clearTimeout(timer);
    pieces.value = Array.from({ length: 90 }, () => ({
        id: nextId++,
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        duration: 2.2 + Math.random() * 1.6,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: 6 + Math.random() * 7,
        turn: (Math.random() - 0.5) * 1440,
    }));
    timer = setTimeout(() => (pieces.value = []), 4500);
}
onBeforeUnmount(() => clearTimeout(timer));
defineExpose({ burst });
</script>

<template>
    <Teleport to="body">
        <div v-if="pieces.length" aria-hidden="true" class="bp-confetti">
            <span
                v-for="piece in pieces"
                :key="piece.id"
                :style="{
                    left: `${piece.left}%`,
                    width: `${piece.size}px`,
                    height: `${piece.size * 0.45}px`,
                    background: piece.color,
                    animationDelay: `${piece.delay}s`,
                    animationDuration: `${piece.duration}s`,
                    '--turn': `${piece.turn}deg`,
                }"
            />
        </div>
    </Teleport>
</template>
