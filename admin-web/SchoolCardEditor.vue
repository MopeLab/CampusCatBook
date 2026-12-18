<script lang="ts">
import Inline from "quill/blots/inline";
import Quill, { Delta } from "quill";
class CopyText extends Inline {
  static blotName = "copy";
  static tagName = "MARK";
}
Quill.register(CopyText);
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { request } from "./api";
import "quill/dist/quill.core.css";
import type { components } from "../generated/api";

type Run = components["schemas"]["SchoolCardRun"];
const emit = defineEmits<{ uploading: [boolean]; error: [string] }>();
const file = ref<HTMLInputElement>();
let position = 0;
function chooseImage() {
  position = editor.getSelection()?.index ?? editor.getLength() - 1;
  file.value?.click();
}
const imageUrl = (id: string) => "/api/v1/admin/media/" + id + "/contact";
async function insertImage() {
  const selected = file.value?.files?.[0];
  if (!selected) return;
  file.value!.value = "";
  if (selected.size > 10 * 1024 * 1024)
    return emit("error", "卡片图片不能超过 10 MiB");
  emit("error", "");
  emit("uploading", true);
  try {
    const data = new FormData();
    data.append("file", selected);
    data.append("purpose", "contact");
    const { id } = await request<{ id: string }>("/admin/media", "POST", data);
    editor.insertEmbed(position, "image", imageUrl(id), "api");
    editor.setSelection(position + 1, 0, "silent");
  } catch (e) {
    emit("error", e instanceof Error ? e.message : "上传失败，请重试");
  } finally {
    emit("uploading", false);
  }
}
const props = defineProps<{ label: string; busy: boolean }>();
const title = defineModel<string>("title", { required: true });
const body = defineModel<Run[]>("body", { required: true });
const formats = ["bold", "italic", "underline", "strike", "copy"] as const;
const labels = ["粗体", "斜体", "下划线", "删除线", "选中文字设为点击可复制"];
const symbols = ["B", "I", "U", "S", "可复制"];
const toolbar = ref<HTMLElement>();
const target = ref<HTMLElement>();
const count = computed(() =>
  body.value.reduce(
    (sum, run) => sum + ("text" in run ? [...run.text].length : 0),
    0,
  ),
);
let editor: Quill;

function readBody(): Run[] {
  const delta = editor.getContents(0, editor.getLength() - 1);
  return delta.ops.flatMap<Run>(({ insert, attributes }) => {
    if (typeof insert === "object" && typeof insert.image === "string") {
      const id = insert.image.split("/").at(-2);
      return id && imageUrl(id) === insert.image ? [{ imageId: id }] : [];
    }
    if (typeof insert !== "string" || !insert) return [];
    const marks = formats.filter((mark) => attributes?.[mark] === true);
    return [{ text: insert, ...(marks.length ? { marks } : {}) }];
  });
}
function applyBody() {
  if (JSON.stringify(readBody()) === JSON.stringify(body.value)) return;
  const delta = new Delta();
  for (const run of body.value) {
    if ("imageId" in run) {
      delta.insert({ image: imageUrl(run.imageId) });
      continue;
    }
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
    formats: [...formats, "image"],
    modules: {
      toolbar: toolbar.value,
      clipboard: { matchers: [["IMG", () => new Delta()]] },
      uploader: {
        handler: () => emit("error", "请用工具栏的「插图」上传图片"),
      },
    },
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
    <header>
      <strong>{{ label }}</strong
      ><slot />
    </header>
    <label>
      标题
      <input v-model="title" required placeholder="输入卡片标题" />
      <small v-if="[...title.trim()].length > 60" role="alert"
        >标题最多 60 字</small
      >
    </label>
    <input
      ref="file"
      type="file"
      hidden
      accept="image/png,image/jpeg,image/webp"
      @change="insertImage"
    />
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
        <button
          type="button"
          class="insert"
          @mousedown.prevent
          @click="chooseImage"
        >
          插图
        </button>
      </div>
      <div ref="target" />
    </div>
    <div class="editor-foot">
      <small>选中文字设为「可复制」，访客点按即可复制。</small>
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
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.format-bar .ql-copy,
.format-bar .insert {
  width: auto;
  padding: 0 12px;
}
.editor-frame :deep(mark) {
  background: var(--accent-soft);
  color: var(--accent-strong);
}
.editor-frame :deep(img) {
  max-width: 120px;
  max-height: 120px;
  vertical-align: middle;
}
.card-editor {
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 16px;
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
