<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import Quill, { Delta } from "quill";
import "quill/dist/quill.core.css";
import type { components } from "../generated/api";

type Run = components["schemas"]["SchoolCardRun"];
const props = defineProps<{ label: string; busy: boolean }>();
const title = defineModel<string>("title", { required: true });
const body = defineModel<Run[]>("body", { required: true });
const formats = ["bold", "italic", "underline", "strike"] as const;
const labels = ["粗体", "斜体", "下划线", "删除线"];
const symbols = ["B", "I", "U", "S"];
const toolbar = ref<HTMLElement>();
const target = ref<HTMLElement>();
const count = computed(() =>
  body.value.reduce((sum, run) => sum + [...run.text].length, 0),
);
let editor: Quill;

function readBody(): Run[] {
  const delta = editor.getContents(0, editor.getLength() - 1);
  return delta.ops.flatMap(({ insert, attributes }) => {
    if (typeof insert !== "string" || !insert) return [];
    const marks = formats.filter((mark) => attributes?.[mark] === true);
    return [{ text: insert, ...(marks.length ? { marks } : {}) }];
  });
}
function applyBody() {
  if (JSON.stringify(readBody()) === JSON.stringify(body.value)) return;
  const delta = new Delta();
  for (const run of body.value) {
    delta.insert(
      run.text,
      Object.fromEntries((run.marks ?? []).map((mark) => [mark, true])),
    );
  }
  editor.setContents(delta.insert("\n"), "silent");
  editor.history.clear();
}
function changed() {
  body.value = readBody();
}
onMounted(() => {
  editor = new Quill(target.value!, {
    formats: [...formats],
    modules: { toolbar: toolbar.value, history: { userOnly: true } },
    readOnly: props.busy,
  });
  editor.root.setAttribute("aria-label", `${props.label}正文`);
  editor.root.setAttribute("role", "textbox");
  editor.root.setAttribute("aria-multiline", "true");
  applyBody();
  editor.on("text-change", changed);
});
watch(body, applyBody);
watch(
  () => props.busy,
  (busy) => editor.enable(!busy),
);
onUnmounted(() => editor.off("text-change", changed));
</script>

<template>
  <section class="card-editor">
    <h2>{{ label }}</h2>
    <label>
      {{ label }}标题
      <input v-model="title" required />
    </label>
    <slot />
    <div class="editor-frame">
      <div ref="toolbar" class="format-bar" :aria-label="`${label}格式`">
        <button
          v-for="(format, index) in formats"
          :key="format"
          type="button"
          :class="'ql-' + format"
          :aria-label="labels[index]"
          :title="labels[index]"
        >
          {{ symbols[index] }}
        </button>
      </div>
      <div ref="target" />
    </div>
    <div class="editor-foot">
      <small v-if="label === '注意事项'">清空正文可隐藏卡片。</small>
      <small v-if="body.length > 256" role="alert"
        >格式片段超过 256 个，请简化部分格式。</small
      >
      <small class="counter" :class="{ exceeded: count > 4000 }"
        >{{ count }} / 4000</small
      >
    </div>
  </section>
</template>

<style scoped>
.card-editor {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.editor-frame {
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
}
.editor-frame:focus-within {
  border-color: var(--accent-strong);
}
.format-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 7px;
  background: var(--surface-soft);
  border-bottom: 1px solid var(--line);
}
.format-bar button {
  width: 40px;
  min-height: 36px;
  padding: 0;
  border-radius: 8px;
}
.format-bar .ql-active {
  background: var(--accent-soft);
  border-color: var(--accent-strong);
  color: var(--accent-strong);
}
.ql-bold {
  font-weight: 700;
}
.ql-italic {
  font-style: italic;
}
.ql-underline {
  text-decoration: underline;
}
.ql-strike {
  text-decoration: line-through;
}
.editor-frame :deep(.ql-editor) {
  min-height: 142px;
  max-height: 360px;
  padding: 12px;
  font: inherit;
  outline: none;
}
.editor-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--muted);
}
.counter {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.exceeded,
[role="alert"] {
  color: var(--danger);
}
</style>
