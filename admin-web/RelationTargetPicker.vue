<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import type { components } from "../generated/api";
import { request } from "./api";

type Target = components["schemas"]["CatRelationTarget"];
const props = defineProps<{
  catId: string;
  excluded: string[];
  selected?: Target;
  campuses: { id: string; name: string }[];
}>();
const emit = defineEmits<{ pick: [target: Target] }>();
const editing = ref(!props.selected);
const input = ref<HTMLInputElement>();
const trigger = ref<HTMLButtonElement>();
const q = ref("");
const results = ref<Target[]>([]);
const options = computed(() =>
  results.value.filter((cat) => !props.excluded.includes(cat.id)),
);
const state = ref<"loading" | "ready" | "error">("loading");
const retry = ref(0);

watch(
  [editing, q, retry, () => props.catId],
  ([open, term, , id], _, onCleanup) => {
    if (!open) return;
    state.value = "loading";
    results.value = [];
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const found = await request<Target[]>(
            "/admin/cats/" +
              id +
              "/relation-targets?" +
              new URLSearchParams({ q: term }),
            "GET",
            undefined,
            controller.signal,
          );
          if (!controller.signal.aborted) {
            results.value = found;
            state.value = "ready";
          }
        } catch {
          if (!controller.signal.aborted) state.value = "error";
        }
      },
      term ? 250 : 0,
    );
    onCleanup(() => {
      clearTimeout(timer);
      controller.abort();
    });
  },
  { immediate: true },
);

function describe(target: Target) {
  const campus = props.campuses.find((c) => c.id === target.campusId)?.name;
  return [campus, target.id.slice(-6)].filter(Boolean).join(" · ");
}
async function toggle() {
  editing.value = !editing.value;
  await nextTick();
  (editing.value ? input.value : trigger.value)?.focus();
}
function pick(target: Target) {
  editing.value = false;
  q.value = "";
  emit("pick", target);
}
</script>

<template>
  <div class="picker">
    <button
      v-if="!editing && selected"
      ref="trigger"
      type="button"
      class="target"
      @click="toggle"
    >
      <strong>{{ selected.name || "未命名" }}</strong>
      <small>{{ describe(selected) }} · 更换</small>
    </button>
    <template v-if="editing">
      <label>
        目标猫咪
        <input
          ref="input"
          v-model="q"
          maxlength="80"
          placeholder="搜索名字或别名"
          @keydown.esc.stop.prevent="selected && toggle()"
        />
      </label>
      <small v-if="state === 'loading'" role="status">正在查找档案…</small>
      <button v-else-if="state === 'error'" type="button" @click="retry++">
        重试搜索
      </button>
      <small v-else-if="!options.length">没有可选档案，试试其他关键词。</small>
      <ul v-else class="choices" aria-label="匹配的猫咪档案">
        <li v-for="target in options" :key="target.id">
          <button type="button" class="target" @click="pick(target)">
            <strong>{{ target.name || "未命名" }}</strong>
            <small>{{ describe(target) }}</small>
          </button>
        </li>
      </ul>
      <button v-if="selected" type="button" @click="toggle">取消更换</button>
    </template>
  </div>
</template>

<style scoped>
.picker,
.target {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.target {
  width: 100%;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}
.target small {
  color: var(--muted);
}
.choices {
  display: grid;
  gap: 4px;
  list-style: none;
  margin: 0;
  padding: 4px;
  max-height: 200px;
  overflow: auto;
}
</style>
