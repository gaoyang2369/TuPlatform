<script setup lang="ts">
import { computed, ref } from "vue";
import { useResizeObserver, useScroll } from "@vueuse/core";
import { BookOpen, Footprints, Layers, Palette, Shapes } from "@lucide/vue";
import { categoryNames } from "./request-display";
const props = defineProps<{ codes: string[]; active: string }>();
const emit = defineEmits<{ select: [code: string] }>();
const strip = ref<HTMLElement>();
const { arrivedState, measure } = useScroll(strip, { observe: { mutation: true } });
useResizeObserver(strip, measure);
const categoryIcons = { DRAWING: Palette, DANCE: Footprints, EXTRACURRICULAR_STUDY: BookOpen, OTHER_SKILL: Shapes };
const categories = computed(() => ["", ...props.codes].map(code => ({
  code, label: categoryNames[code] || code || "全部", icon: categoryIcons[code as keyof typeof categoryIcons] || Layers,
})));
</script>
<template>
  <div class="relative min-w-0 max-w-full">
    <div ref="strip" role="group" aria-label="教学类别" class="discovery-strip flex max-w-full gap-1 overflow-x-auto">
      <button v-for="c in categories" :key="c.code" type="button" :aria-pressed="active===c.code"
        @click="emit('select', c.code)"
        class="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 text-sm font-medium text-secondary-foreground transition-colors hover:bg-blue-50 aria-pressed:bg-primary aria-pressed:text-white">
        <component :is="c.icon" class="size-4"/>{{ c.label }}
      </button>
    </div>
    <span v-if="!arrivedState.right" aria-hidden="true" class="pointer-events-none absolute inset-y-0 right-0 w-5 bg-linear-to-r from-transparent to-card md:hidden"/>
  </div>
</template>
