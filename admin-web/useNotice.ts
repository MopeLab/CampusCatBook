import { ref, watch } from "vue";

// Only success notices expire. Validation and conflict messages stay visible.
export function useNotice() {
  const message = ref("");
  watch(message, (value, _, onCleanup) => {
    if (!value) return;
    const timeout = window.setTimeout(() => (message.value = ""), 3500);
    onCleanup(() => window.clearTimeout(timeout));
  });
  return message;
}
