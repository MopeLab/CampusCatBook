<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import type { components } from "../generated/api";
import { request, ApiError } from "./api";
type S = components["schemas"];
type Cat = S["AdminCat"];
type Form = S["Draft"] & {
  lifeStatus: S["CatLifeStatus"];
  neuterStatus: S["CatNeuterStatus"];
  customFields: S["CatCustomField"][];
};
const props = defineProps<{ initialCampus: string }>();
const filters = ref({
  q: "",
  status: props.initialCampus ? "published" : "",
  campusId: props.initialCampus,
});
const campuses = ref<{ id: string; name: string; enabled: boolean }[]>([]);
const conflict = ref(false);
type Page = {
  items: {
    id: string;
    name: string;
    status: Cat["status"];
    editor: string;
    liveCampusId: string | null;
    hasDraft: boolean;
  }[];
  hasMore: boolean;
};
const base = "/admin/cats";
const labels = { draft: "未发布", published: "已发布", unpublished: "已下架" };
const neuterStatuses = {
  neutered: "已绝育",
  unneutered: "未绝育",
  unknown: "未知",
} satisfies Record<S["CatNeuterStatus"], string>;
const lifeStatuses = {
  healthy: { label: "健康", date: "", note: "" },
  hospitalized: { label: "送医", date: "送医日期", note: "送医原因" },
  missing: { label: "失踪", date: "失踪日期", note: "失踪说明" },
  adopted: { label: "送养", date: "送养日期", note: "送养说明" },
  deceased: { label: "离世", date: "离世日期", note: "离世原因" },
} satisfies Record<
  S["CatLifeStatus"],
  { label: string; date: string; note: string }
>;
const page = ref<Page>(),
  offset = ref(0),
  config = ref<S["Config"]>(),
  cat = ref<Cat>(),
  form = ref<Form>();
const busy = ref(false),
  message = ref(""),
  error = ref(""),
  preview = ref<HTMLDialogElement>(),
  baseline = ref("");
const aliases = ref("");
const temperamentInput = ref<HTMLInputElement>();
const temperamentPicker = ref<HTMLDetailsElement>();
const temperamentOptions = ref<string[]>([]);
const loadingTemperaments = ref(false);
const temperamentError = ref(false);
const snapshot = () => JSON.stringify([form.value, aliases.value]);
const dirty = computed(() => !!form.value && snapshot() !== baseline.value);
const lifeStatus = computed(
  () => lifeStatuses[form.value?.lifeStatus ?? "healthy"],
);
const campus = computed(
  () => config.value?.campuses.find((c) => c.id === form.value?.campusId)?.name,
);
const coat = computed(
  () => config.value?.coatColors.find((c) => c.code === form.value?.coatColor),
);
const ready = computed(
  () => !!(form.value?.name.trim() && campus.value && coat.value),
);
const image = (id: string, size = "card") =>
  "/api/v1/admin/media/" + id + "/" + size;
const defaultCover = "/api/v1/media/default-cover";
const defaultCoverId = "00000000-0000-4000-8000-000000000000";
function leave() {
  return !busy.value && (!dirty.value || confirm("放弃尚未保存的修改？"));
}
defineExpose({ leave });
function guard(e: BeforeUnloadEvent) {
  if (dirty.value || busy.value) e.preventDefault();
}
async function run(task: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  error.value = "";
  try {
    await task();
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) conflict.value = true;
    error.value =
      e instanceof ApiError ? e.message : "连接失败，请检查网络后重试";
  } finally {
    busy.value = false;
  }
}
function show(c: Cat) {
  conflict.value = false;
  if (temperamentPicker.value) temperamentPicker.value.open = false;
  cat.value = c;
  const d = c.draft ?? c.published!;
  form.value = {
    name: d.name,
    aliases: [...d.aliases],
    campusId: d.campusId,
    coatColor: d.coatColor,
    marks: d.marks,
    bio: d.bio,
    location: d.location ?? "",
    neuterStatus: d.neuterStatus ?? "unknown",
    temperament: d.temperament ?? "",
    photoIds: d.photoIds.filter((id) => id !== defaultCoverId),
    lifeStatus: d.lifeStatus ?? "healthy",
    statusDate: d.statusDate ?? "",
    statusNote: d.statusNote ?? "",
    customFields: (d.customFields ?? []).map((field) => ({ ...field })),
  };
  aliases.value = d.aliases.join("\n");
  baseline.value = snapshot();
  history.replaceState(null, "", "?id=" + c.id);
}
async function loadTemperaments() {
  if (!temperamentPicker.value?.open || loadingTemperaments.value) return;
  temperamentError.value = false;
  loadingTemperaments.value = true;
  try {
    temperamentOptions.value = await request<string[]>(base + "/temperaments");
  } catch {
    temperamentError.value = true;
  } finally {
    loadingTemperaments.value = false;
  }
}
function pickTemperament(value: string) {
  form.value!.temperament = value;
  temperamentPicker.value!.open = false;
  temperamentInput.value?.focus();
}
function clearStatusDetails() {
  if (!form.value) return;
  form.value.statusDate = "";
  form.value.statusNote = "";
}
async function list(start = 0) {
  const params = new URLSearchParams({ offset: String(start) });
  for (const [key, value] of Object.entries(filters.value))
    if (value) params.set(key, value);
  page.value = await request<Page>(base + "?" + params);
  offset.value = start;
}
function open(id?: string) {
  if (!leave()) return;
  run(async () => {
    show(
      id
        ? await request<Cat>(base + "/" + id)
        : await request<Cat>(base, "POST"),
    );
    if (!id) await list();
  });
}
function initialize() {
  return run(async () => {
    config.value = await request<S["Config"]>("/config");
    campuses.value = await request("/admin/campuses");
    await list();
    const id = new URLSearchParams(location.search).get("id");
    if (id && /^[a-f0-9-]{36}$/i.test(id))
      show(await request<Cat>(base + "/" + id));
  });
}
onMounted(() => {
  window.addEventListener("beforeunload", guard);
  initialize();
});
onUnmounted(() => window.removeEventListener("beforeunload", guard));

function upload(event: Event) {
  const el = event.target as HTMLInputElement,
    file = el.files?.[0];
  el.value = "";
  if (!file) return;
  run(async () => {
    if (file.size > 10485760)
      throw new ApiError(413, "请选择不超过 10 MiB 的照片");
    const body = new FormData();
    body.append("file", file);
    const { id } = await request<{ id: string }>("/admin/media", "POST", body);
    form.value!.photoIds.push(id);
  });
}
function change(action: "draft" | "publish" | "unpublish") {
  const fields = form.value;
  if (!cat.value || !fields) return;
  if (
    action === "unpublish" &&
    !confirm("下架后，访客将无法打开此档案。确定下架？")
  )
    return;
  preview.value?.close();
  run(async () => {
    const current = cat.value!;
    const draft =
      action === "draft"
        ? {
            ...fields,
            statusDate: fields.statusDate || null,
            aliases: aliases.value
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : undefined;
    show(
      await request<Cat>(
        base + "/" + current.id + "/" + action,
        action === "draft" ? "PUT" : "POST",
        { expectedVersion: current.version, draft },
      ),
    );
    message.value = {
      draft: "草稿已保存",
      publish: "档案已发布",
      unpublish: "档案已下架",
    }[action];
    await list();
  });
}
</script>
<template>
  <main>
    <aside class="panel">
      <div class="row">
        <h2>档案</h2>
        <button class="primary" :disabled="busy || !page" @click="open()">
          新建档案
        </button>
      </div>
      <form @submit.prevent="run(() => list())">
        <input
          v-model="filters.q"
          placeholder="名字或别名"
          aria-label="搜索档案"
        />
        <select v-model="filters.status" aria-label="状态筛选">
          <option value="">全部状态</option>
          <option v-for="(label, key) in labels" :value="key">
            {{ label }}
          </option>
        </select>
        <select v-model="filters.campusId" aria-label="范围筛选">
          <option value="">全部校区</option>
          <option v-for="c in campuses" :value="c.id">{{ c.name }}</option>
        </select>
        <button :disabled="busy">筛选</button>
      </form>
      <p v-if="page && !page.items.length">没有匹配的档案</p>
      <button v-if="!page && !busy" @click="initialize">重新连接</button>
      <button
        v-for="item in page?.items"
        class="item"
        :aria-current="item.id === cat?.id"
        :disabled="busy"
        @click="open(item.id)"
      >
        <strong>{{ item.name || "未命名" }}</strong><small
          >{{ labels[item.status]
          }}{{
            item.status === "published" && item.hasDraft ? " · 有草稿" : ""
          }}
          · {{ item.id.slice(-6) }} · {{ item.editor }}
          {{ campuses.find((c) => c.id === item.liveCampusId)?.name }}</small
        >
      </button>
      <div class="row" v-if="offset || page?.hasMore">
        <button
          :disabled="busy || !offset"
          @click="run(() => list(offset - 20))"
        >
          上一页</button
        ><button
          :disabled="busy || !page?.hasMore"
          @click="run(() => list(offset + 20))"
        >
          下一页
        </button>
      </div>
    </aside>
    <section class="panel">
      <h1 v-if="!cat">
        {{
          busy
            ? "正在读取…"
            : page?.items.length
              ? "选择一份档案"
              : "新建第一份档案"
        }}
      </h1>
      <template v-if="cat && form">
        <div class="row">
          <h1>编辑档案</h1>
          <span
            >{{ labels[cat.status] }} · v{{ cat.version
            }}{{ dirty ? " · 未保存" : cat.draft ? " · 有草稿" : "" }}</span
          >
        </div>
        <small
          >档案 ID　<code>{{ cat.id }}</code></small
        >
        <fieldset :disabled="busy">
          <label
            >主名<input v-model="form.name" placeholder="最多 40 字"
          /></label>
          <div class="pair">
            <label
              >校区<select v-model="form.campusId">
                <option :value="null">请选择</option>
                <option
                  v-for="c in campuses"
                  :value="c.id"
                  :disabled="!c.enabled"
                >
                  {{ c.name }}{{ c.enabled ? "" : "（已停用）" }}
                </option>
              </select></label
            >
            <label
              >花色<select v-model="form.coatColor" aria-describedby="coat-guide">
                <option :value="null">请选择</option>
                <option v-for="c in config?.coatColors" :value="c.code">
                  {{ c.label }}
                </option>
              </select></label
            >
          </div>
          <small id="coat-guide">
            {{ coat?.guide || "按远看最容易辨认的特征来选。优先看重点色、三花或玳瑁，再看主体颜色和明显条纹。" }}
          </small>
          <label
            >猫咪当前状态
            <select v-model="form.lifeStatus" @change="clearStatusDetails">
              <option
                v-for="(status, code) in lifeStatuses"
                :key="code"
                :value="code"
              >
                {{ status.label }}
              </option>
            </select>
          </label>
          <div v-if="lifeStatus.date" class="pair">
            <label
              >{{ lifeStatus.date }}（选填）<input
                type="date"
                v-model="form.statusDate"
            /></label>
            <label
              >{{ lifeStatus.note }}（选填）<input
                v-model="form.statusNote"
                maxlength="200"
            /></label>
          </div>
          <div class="photos">
            <div v-for="(id, i) in form.photoIds" :key="id">
              <img :src="image(id)" :alt="'照片 ' + (i + 1)" />
              <button
                v-if="i"
                @click="form.photoIds.unshift(...form.photoIds.splice(i, 1))"
              >
                设封面</button
              ><small v-else>封面　</small>
              <button @click="form.photoIds.splice(i, 1)">移除</button>
              <div>
                <button
                  :disabled="!i"
                  @click="
                    form.photoIds.splice(
                      i - 1,
                      0,
                      ...form.photoIds.splice(i, 1),
                    )
                  "
                >
                  前移
                </button>
                <button
                  :disabled="i === form.photoIds.length - 1"
                  @click="
                    form.photoIds.splice(
                      i + 1,
                      0,
                      ...form.photoIds.splice(i, 1),
                    )
                  "
                >
                  后移
                </button>
              </div>
            </div>
          </div>
          <label v-if="form.photoIds.length < 12"
            >上传照片<input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              @change="upload"
            /><small
              >照片可选，未上传时使用默认封面。首张照片为封面，每张最多 10 MiB。</small
            ></label
          >
          <label
            >别名<textarea
              rows="2"
              placeholder="每行一个，最多 12 个"
              v-model="aliases"
            />
          </label>
          <label>辨认特征<input v-model="form.marks" /></label>
          <label>出没地点（选填）<input v-model="form.location" maxlength="200" /></label>
          <label>
            绝育情况
            <select v-model="form.neuterStatus">
              <option v-for="(label, code) in neuterStatuses" :key="code" :value="code">
                {{ label }}
              </option>
            </select>
          </label>
          <div class="temperament-field">
            <label>性格（选填）<input ref="temperamentInput" v-model="form.temperament" maxlength="200" /></label>
            <details ref="temperamentPicker" @toggle="loadTemperaments">
              <summary>快捷填充</summary>
              <small v-if="loadingTemperaments" aria-live="polite">正在读取性格选项…</small>
              <button v-else-if="temperamentError" type="button" @click="loadTemperaments">重试读取性格选项</button>
              <small v-else-if="!temperamentOptions.length">保存填写过性格的草稿后，这里会出现快捷选项。</small>
              <ul v-else class="temperament-options" aria-label="性格快捷选项">
                <li v-for="option in temperamentOptions" :key="option">
                  <button type="button" @click="pickTemperament(option)">{{ option }}</button>
                </li>
              </ul>
            </details>
          </div>
          <label
            >简介<textarea
              rows="4"
              placeholder="最多 2000 字"
              v-model="form.bio"
            />
          </label>
          <section class="custom-fields" aria-labelledby="custom-fields-title">
            <div class="row">
              <h3 id="custom-fields-title">自定义字段</h3>
              <button
                type="button"
                :disabled="form.customFields.length >= 12"
                @click="form.customFields.push({ label: '', value: '' })"
              >
                添加字段
              </button>
            </div>
            <div
              v-for="(field, i) in form.customFields"
              :key="i"
              class="custom-field"
            >
              <label
                >字段名称<input v-model="field.label" maxlength="40"
              /></label>
              <label
                >内容<textarea v-model="field.value" rows="2" maxlength="500" />
              </label>
              <button
                type="button"
                :aria-label="field.label ? '移除' + field.label : '移除此字段'"
                @click="form.customFields.splice(i, 1)"
              >
                移除
              </button>
            </div>
          </section>
          <small>发布前请填好主名、校区和花色，再保存草稿。</small>
          <div class="actions">
            <button
              v-if="cat.published"
              :disabled="dirty"
              @click="change('unpublish')"
            >
              下架
            </button>
            <button @click="open(cat.id)">重新读取</button>
            <button :disabled="!dirty" @click="change('draft')">
              保存草稿
            </button>
            <button
              class="primary"
              :disabled="dirty || !cat.draft || !ready"
              @click="preview?.showModal()"
            >
              预览发布
            </button>
          </div>
        </fieldset>
        <dialog ref="preview">
          <h2>发布预览 · v{{ cat.version }}</h2>
          <template v-if="form.photoIds.length">
            <img
              v-for="id in form.photoIds"
              :key="id"
              :src="image(id, 'detail')"
              alt="档案照片"
            />
          </template>
          <img v-else :src="defaultCover" alt="默认封面" />
          <h1>{{ form.name }}</h1>
          <p>{{ campus }} · {{ coat?.label }}</p>
          <p>当前状态　{{ lifeStatus.label }}</p>
          <p v-if="form.statusDate">
            {{ lifeStatus.date }}　{{ form.statusDate }}
          </p>
          <p v-if="form.statusNote">
            {{ lifeStatus.note }}　{{ form.statusNote }}
          </p>
          <p>{{ form.aliases.join("、") }}</p>
          <p>{{ form.marks }}</p>
          <p v-if="form.location">出没地点　{{ form.location }}</p>
          <p>绝育情况　{{ neuterStatuses[form.neuterStatus] }}</p>
          <p v-if="form.temperament">性格　{{ form.temperament }}</p>
          <p>{{ form.bio }}</p>
          <template v-for="field in form.customFields" :key="field.label">
            <p v-if="field.value">
              <strong>{{ field.label }}</strong
              ><br />{{ field.value }}
            </p>
          </template>
          <p v-if="form.photoIds.length">请确认照片已获授权。</p>
          <p v-else>该档案将使用默认封面。</p>
          <div class="actions">
            <button @click="preview?.close()">返回编辑</button
            ><button class="primary" @click="change('publish')">
              确认发布
            </button>
          </div>
        </dialog>
      </template>
      <p v-if="conflict && cat">
        已保留当前输入。<a
          :href="'?id=' + cat.id"
          target="_blank"
          rel="noopener"
          >另开最新版本进行比较</a
        >，核对后再重新读取。
      </p>
      <p v-if="error" role="alert">{{ error }}</p>
      <p role="status">{{ busy ? "处理中…" : message }}</p>
    </section>
  </main>
</template>
<style scoped>
main {
  margin: 30px auto;
  width: min(92%, 1100px);
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
aside,
section,
dialog {
  min-width: 0;
  overflow-wrap: anywhere;
}
aside form {
  display: grid;
  gap: 8px;
}
aside {
  display: grid;
  gap: 12px;
  max-height: 80vh;
  overflow: auto;
}
.item {
  text-align: left;
  white-space: normal;
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}
.item[aria-current="true"] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
small {
  color: var(--muted);
}
fieldset {
  margin: 20px 0 0;
  border: 0;
  padding: 0;
  min-width: 0;
  display: grid;
  gap: 16px;
}
input,
select,
textarea {
  min-width: 0;
}
textarea {
  resize: vertical;
}
.row,
.actions,
.photos {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.row {
  justify-content: space-between;
}
.actions {
  justify-content: flex-end;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.custom-fields {
  display: grid;
  gap: 12px;
}
.temperament-field {
  display: grid;
  gap: 8px;
}
.temperament-field summary {
  width: fit-content;
  min-height: 32px;
  cursor: pointer;
  color: var(--accent-strong);
}
.temperament-options {
  display: grid;
  gap: 6px;
  max-height: 220px;
  overflow: auto;
  padding: 4px;
  margin: 0;
  list-style: none;
}
.temperament-options button {
  width: 100%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  text-align: left;
}
.custom-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
  align-items: start;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.photos:empty {
  display: none;
}
.photos img {
  display: block;
  width: 145px;
  height: 110px;
  object-fit: cover;
  border-radius: 8px;
}
.photos button {
  padding: 4px 8px;
  font-size: 14px;
  margin-top: 6px;
}
dialog {
  width: min(92%, 480px);
  border: none;
  border-radius: 16px;
  padding: 24px;
  color: inherit;
}
dialog::backdrop {
  background: #5b432f66;
}
dialog img {
  display: block;
  width: 100%;
  max-height: 360px;
  object-fit: contain;
  margin: 14px 0;
}
dialog p {
  white-space: pre-wrap;
  margin-bottom: 12px;
}
[role="status"],
[role="alert"] {
  position: sticky;
  bottom: 0;
}
[role="status"]:not(:empty) {
  padding: 12px;
  color: var(--accent-strong);
  background: var(--accent-soft);
}
@media (max-width: 760px) {
  main {
    grid-template-columns: minmax(0, 1fr);
  }
  aside {
    max-height: 32vh;
  }
}
@media (max-width: 480px) {
  .custom-field {
    grid-template-columns: minmax(0, 1fr);
  }
  .custom-field button {
    justify-self: end;
  }
}
</style>
