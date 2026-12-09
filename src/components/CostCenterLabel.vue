<script setup lang="ts">
import { defineProps, onBeforeUnmount, ref, withDefaults } from 'vue';
import { groupUrl } from '../api';
import Avatar from './Avatar.vue';

const props = withDefaults(
    defineProps<{
        number: string;
        name: string;
        groupId?: number;
        groupTitle?: string;
        groupImageUrl?: string | null;
        groupInitials?: string;
        groupColor?: string;
        focusable?: boolean;
    }>(),
    {
        focusable: true,
        groupId: undefined,
        groupTitle: undefined,
        groupImageUrl: undefined,
        groupInitials: undefined,
        groupColor: undefined,
    },
);

const anchor = ref<HTMLElement>();
const open = ref(false);
const position = ref({ top: 0, left: 0 });
let closeTimer: ReturnType<typeof setTimeout> | undefined;

function show() {
    clearTimeout(closeTimer);
    const rect = anchor.value?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(260, window.innerWidth - 16);
    position.value = {
        top: rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    };
    open.value = true;
}
// Kurz verzögert schließen, damit man mit der Maus ins Popup wechseln und den Link anklicken kann.
function hide() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => (open.value = false), 200);
}
onBeforeUnmount(() => clearTimeout(closeTimer));
</script>

<template>
    <span
        ref="anchor"
        class="bp-cc"
        :tabindex="props.focusable ? 0 : undefined"
        @blur="hide"
        @focus="show"
        @keydown.esc="open = false"
        @mouseenter="show"
        @mouseleave="hide"
    >
        <span class="bp-number">{{ props.number }}</span> {{ props.name }}
    </span>
    <Teleport to="body">
        <div
            v-if="open"
            class="bp-pop"
            role="tooltip"
            :style="{ top: `${position.top}px`, left: `${position.left}px` }"
            @focusin="show"
            @focusout="hide"
            @mouseenter="show"
            @mouseleave="hide"
        >
            <span class="bp-pop-label">Verknüpfte Gruppe</span>
            <template v-if="props.groupId !== undefined">
                <span class="bp-pop-group">
                    <Avatar
                        :color="props.groupColor"
                        :image-url="props.groupImageUrl"
                        :initials="props.groupInitials"
                        :label="props.groupTitle ?? `Gruppe ${props.groupId}`"
                        :round="false"
                        :size="40"
                    />
                    <strong>{{ props.groupTitle ?? `Gruppe ${props.groupId}` }}</strong>
                </span>
                <a class="bp-pop-link" :href="groupUrl(props.groupId)" rel="noopener" target="_blank" @click.stop>
                    Zur Gruppe ↗
                </a>
            </template>
            <span v-else class="bp-pop-empty">Keine Gruppe verknüpft</span>
        </div>
    </Teleport>
</template>
