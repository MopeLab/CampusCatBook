<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";
import { ApiError, request } from "./api";

const props = withDefaults(
  defineProps<{ label: string; purpose?: "logo" | "about-logo" }>(),
  { purpose: "logo" },
);
const emit = defineEmits<{ uploaded: [string]; uploading: [boolean] }>();
const size = 256;
const dialog = ref<HTMLDialogElement>();
const canvas = ref<HTMLCanvasElement>();
const zoom = ref(1);
const error = ref("");
const uploading = ref(false);
let source: HTMLImageElement | undefined;
let selection = 0;
let x = 0;
let y = 0;
let drag:
  | {
      id: number;
      startX: number;
      startY: number;
      x: number;
      y: number;
      scale: number;
    }
  | undefined;

function draw() {
  const ctx = canvas.value?.getContext("2d");
  if (!ctx || !source) return;
  const scale =
    (size / Math.min(source.naturalWidth, source.naturalHeight)) * zoom.value;
  const width = source.naturalWidth * scale;
  const height = source.naturalHeight * scale;
  const limitX = (width - size) / 2;
  const limitY = (height - size) / 2;
  x = Math.max(-limitX, Math.min(x, limitX));
  y = Math.max(-limitY, Math.min(y, limitY));
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, 2 * Math.PI);
  ctx.clip();
  ctx.drawImage(source, x - limitX, y - limitY, width, height);
  ctx.restore();
}

async function choose(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  error.value = "";
  const selected = ++selection;
  if (file.size > 10 * 1024 * 1024) {
    error.value = "请选择 10 MiB 以内的图片";
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (selected !== selection) return;
    if (image.naturalWidth * image.naturalHeight > 24_000_000) {
      error.value = "图片最多 2400 万像素";
      return;
    }
    source = image;
    x = y = 0;
    zoom.value = 1;
    dialog.value?.showModal();
    draw();
  } catch {
    if (selected === selection)
      error.value = "无法打开这张图片，请选择有效的 JPEG、PNG 或 WebP";
  } finally {
    URL.revokeObjectURL(url);
  }
}

function startDrag(event: PointerEvent) {
  if (drag || uploading.value || event.button !== 0) return;
  const target = event.currentTarget as HTMLCanvasElement;
  target.setPointerCapture(event.pointerId);
  drag = {
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x,
    y,
    scale: size / target.getBoundingClientRect().width,
  };
}

function move(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  x = drag.x + (event.clientX - drag.startX) * drag.scale;
  y = drag.y + (event.clientY - drag.startY) * drag.scale;
  draw();
}

function stopDrag(event: PointerEvent) {
  if (drag?.id === event.pointerId) drag = undefined;
}

function nudge(event: KeyboardEvent) {
  if (!event.key.startsWith("Arrow") || uploading.value) return;
  event.preventDefault();
  const step = event.shiftKey ? 16 : 4;
  x +=
    event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
  y += event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
  draw();
}

function reset() {
  source = undefined;
  drag = undefined;
  error.value = "";
}

async function confirmCrop() {
  if (!canvas.value || !source || uploading.value) return;
  const crop = canvas.value;
  uploading.value = true;
  emit("uploading", true);
  error.value = "";
  try {
    const blob = await new Promise<Blob | null>((resolve) =>
      crop.toBlob(resolve, "image/png"),
    );
    if (!blob) throw Error();
    const form = new FormData();
    form.append("file", blob, "logo.png");
    form.append("purpose", props.purpose);
    const { id } = await request<{ id: string }>("/admin/media", "POST", form);
    emit("uploaded", id);
    dialog.value?.close();
  } catch (e) {
    error.value =
      e instanceof ApiError ? e.message : "暂时无法上传标识，请重试";
  } finally {
    uploading.value = false;
    emit("uploading", false);
  }
}
watch(zoom, draw);
onUnmounted(() => ++selection);
</script>

<template>
  <div>
    <label
      >{{ label
      }}<input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        @change="choose"
    /></label>
    <small v-if="!source && error" role="alert">{{ error }}</small>
    <dialog
      ref="dialog"
      aria-label="裁切标识"
      @close="reset"
      @cancel="uploading && $event.preventDefault()"
    >
      <h2>裁切标识</h2>
      <p>拖动图片并调整缩放，圆内区域将用于展示。</p>
      <canvas
        ref="canvas"
        :width="size"
        :height="size"
        tabindex="0"
        aria-label="裁切预览，可用方向键移动图片"
        @pointerdown="startDrag"
        @pointermove="move"
        @lostpointercapture="stopDrag"
        @keydown="nudge"
      />
      <label
        >缩放<input
          type="range"
          min="1"
          max="4"
          step="0.01"
          v-model.number="zoom"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="crop-actions">
        <button type="button" :disabled="uploading" @click="dialog?.close()">
          取消
        </button>
        <button
          class="primary"
          type="button"
          :disabled="uploading"
          @click="confirmCrop"
        >
          {{ uploading ? "上传中…" : "确认裁切并上传" }}
        </button>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
dialog {
  width: min(92%, 420px);
  max-height: 90dvh;
  border: 1px solid var(--line);
  border-radius: 20px;
  padding: 22px;
  color: var(--ink);
  background: var(--surface);
}
dialog::backdrop {
  background: rgba(48, 41, 35, 0.46);
}
dialog p {
  color: var(--muted);
  margin: 4px 0 12px;
}
canvas {
  display: block;
  width: min(100%, 256px);
  height: auto;
  margin: 16px auto;
  background: var(--accent-soft);
  border-radius: 50%;
  cursor: grab;
  touch-action: none;
}
canvas:active {
  cursor: grabbing;
}
input[type="range"] {
  accent-color: var(--accent-strong);
  padding: 0;
}
.crop-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-top: 12px;
}
[role="alert"] {
  color: var(--danger);
}
</style>
