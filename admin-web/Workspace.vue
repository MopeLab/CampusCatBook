<script setup lang="ts">
import calico from "../miniprogram/src/assets/home/calico.svg";
import { ref, computed, nextTick, onMounted, onUnmounted } from "vue";
import type { components } from "../generated/api";
import { request, ApiError } from "./api";
import { useNotice } from "./useNotice";
import RelationTargetPicker from "./RelationTargetPicker.vue";
type S = components["schemas"];
type Cat = S["AdminCat"];
type Form = S["Draft"] & {
  lifeStatus: S["CatLifeStatus"];
  neuterStatus: S["CatNeuterStatus"];
  customFields: S["CatCustomField"][];
  relations: S["CatRelationInput"][];
};
type RelationRole = S["CatRelationRole"];
const relationLabels = {
  father: "父亲",
  mother: "母亲",
  parent: "父母",
  son: "儿子",
  daughter: "女儿",
  child: "子女",
  sibling: "兄弟姐妹",
  playmate: "玩伴",
  custom: "自定义",
  brothers: "兄弟",
  sisters: "姐妹",
  "mixed-siblings": "兄妹／姐弟",
} satisfies Record<S["CatRelationType"], string>;
const parents: RelationRole[] = ["parent", "father", "mother"];
const children: RelationRole[] = ["child", "son", "daughter"];
const roles: RelationRole[] = [
  ...parents,
  ...children,
  "sibling",
  "playmate",
  "custom",
];
const reverseRoles = (role: RelationRole): RelationRole[] =>
  parents.includes(role)
    ? children
    : children.includes(role)
      ? parents
      : [role];
const relationTargets = ref<Record<string, S["CatRelationTarget"]>>({});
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
const genders = { male: "公", female: "母", unknown: "未知" } satisfies Record<
  S["CatGender"],
  string
>;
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
  message = useNotice(),
  error = ref(""),
  preview = ref<HTMLDialogElement>(),
  baseline = ref("");
const editor = ref<HTMLElement>();
const results = ref<HTMLElement>();
const aliases = ref("");
const temperamentInput = ref<HTMLInputElement>();
const temperamentPicker = ref<HTMLDetailsElement>();
const temperamentOptions = ref<string[]>([]);
const loadingTemperaments = ref(false);
const temperamentError = ref(false);
const snapshot = () => JSON.stringify([form.value, aliases.value]);
const dirty = computed(() => !!form.value && snapshot() !== baseline.value);
const otherRelations = computed(
  () =>
    cat.value?.relations?.filter((link) => link.ownerCatId !== cat.value?.id) ??
    [],
);
const incompleteRelations = computed(() =>
  form.value?.relations.some(
    (link) =>
      !link.targetCatId || (link.type === "custom" && !link.label?.trim()),
  ),
);
const lifeStatus = computed(
  () => lifeStatuses[form.value?.lifeStatus ?? "healthy"],
);
const allowsAdoption = (status: S["CatLifeStatus"]) =>
  status !== "adopted" && status !== "deceased";
const canMarkAdoptable = computed(() =>
  allowsAdoption(form.value?.lifeStatus ?? "healthy"),
);
const maxPhotos = 12;
const campus = computed(
  () => config.value?.campuses.find((c) => c.id === form.value?.campusId)?.name,
);
const coat = computed(() =>
  config.value?.coatColors.find((c) => c.code === form.value?.coatColor),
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
    if (
      e instanceof ApiError &&
      e.status === 409 &&
      e.code !== "relation_conflict"
    )
      conflict.value = true;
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
  const owned = c.relations?.filter((link) => link.ownerCatId === c.id) ?? [];
  relationTargets.value = Object.fromEntries(
    owned.map((link) => [
      link.targetCatId,
      { id: link.targetCatId, name: link.name, campusId: link.campusId },
    ]),
  );
  form.value = {
    name: d.name,
    aliases: [...d.aliases],
    campusId: d.campusId,
    coatColor: d.coatColor,
    marks: d.marks,
    bio: d.bio,
    location: d.location ?? "",
    gender: d.gender ?? null,
    adoptable:
      d.adoptable === true && allowsAdoption(d.lifeStatus ?? "healthy"),
    neuterStatus: d.neuterStatus ?? "unknown",
    neuterDate: d.neuterDate ?? "",
    notes: d.notes ?? "",
    temperament: d.temperament ?? "",
    photoIds: d.photoIds.filter((id) => id !== defaultCoverId),
    lifeStatus: d.lifeStatus ?? "healthy",
    statusDate: d.statusDate ?? "",
    statusNote: d.statusNote ?? "",
    customFields: (d.customFields ?? []).map((field) => ({ ...field })),
    relations:
      c.draft?.relations?.map((link) => ({ ...link })) ??
      owned.map((link) => ({
        targetCatId: link.targetCatId,
        type: link.type as RelationRole,
        reverseType: link.reverseType!,
        label: link.label,
        reverseLabel: link.reverseLabel,
      })),
  };
  aliases.value = d.aliases.join("\n");
  baseline.value = snapshot();
  history.replaceState(null, "", "?id=" + c.id);
}
function addRelation() {
  form.value?.relations.push({
    targetCatId: "",
    type: "parent",
    reverseType: "child",
  });
}
function pickRelation(i: number, target: S["CatRelationTarget"]) {
  relationTargets.value[target.id] = target;
  form.value!.relations[i].targetCatId = target.id;
}
function selectRelationType(link: S["CatRelationInput"]) {
  const choices = reverseRoles(link.type);
  if (!choices.includes(link.reverseType)) link.reverseType = choices[0];
  if (link.type !== "custom") {
    delete link.label;
    delete link.reverseLabel;
  }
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
  if (!canMarkAdoptable.value) form.value.adoptable = false;
}
async function list(start = 0) {
  const params = new URLSearchParams({ offset: String(start) });
  for (const [key, value] of Object.entries(filters.value))
    if (value) params.set(key, value);
  page.value = await request<Page>(base + "?" + params);
  offset.value = start;
  if (results.value) results.value.scrollTop = 0;
}
function open(id?: string) {
  if (!leave()) return;
  run(async () => {
    show(
      id
        ? await request<Cat>(base + "/" + id)
        : await request<Cat>(base, "POST"),
    );
    await nextTick();
    editor.value?.focus({ preventScroll: true });
    editor.value?.scrollIntoView({ block: "start" });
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
  const el = event.target as HTMLInputElement;
  const files = Array.from(el.files ?? []);
  el.value = "";
  const fields = form.value;
  if (!fields || files.length === 0) return;
  run(async () => {
    const remaining = maxPhotos - fields.photoIds.length;
    if (files.length > remaining) {
      error.value = `相册最多 ${maxPhotos} 张，还可添加 ${remaining} 张。请重新选择。`;
      return;
    }
    const failures: string[] = [];
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) {
        failures.push(`${file.name}（超过 10 MiB）`);
        continue;
      }
      const body = new FormData();
      body.append("file", file);
      try {
        const { id } = await request<{ id: string }>(
          "/admin/media",
          "POST",
          body,
        );
        fields.photoIds.push(id);
      } catch (e) {
        failures.push(
          `${file.name}（${e instanceof ApiError ? e.message : "网络连接失败"}）`,
        );
      }
    }
    const uploaded = files.length - failures.length;
    if (uploaded) message.value = `已上传 ${uploaded} 张照片`;
    if (failures.length)
      error.value = `${failures.length} 张照片上传失败，可重新选择失败的照片。${failures.join("、")}`;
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
            adoptable: canMarkAdoptable.value && fields.adoptable === true,
            statusDate: fields.statusDate || null,
            neuterDate:
              fields.neuterStatus === "neutered"
                ? fields.neuterDate || null
                : null,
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
    <aside class="panel" aria-label="档案目录">
      <div class="row">
        <h2>猫咪档案</h2>
        <button class="primary" :disabled="busy || !page" @click="open()">
          新建档案
        </button>
      </div>
      <form @submit.prevent="run(() => list())">
        <input
          type="search"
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
      <div ref="results" class="results">
        <p v-if="page && !page.items.length">没有匹配的档案</p>
        <button v-if="!page && !busy" @click="initialize">重新连接</button>
        <button
          v-for="item in page?.items"
          :key="item.id"
          class="item"
          :aria-current="item.id === cat?.id"
          :disabled="busy"
          @click="open(item.id)"
        >
          <span class="name-line">
            <strong>{{ item.name || "未命名" }}</strong>
            <span :class="['publication', item.status]">{{
              labels[item.status]
            }}</span>
          </span>
          <small>
            {{ campuses.find((c) => c.id === item.liveCampusId)?.name }}
            {{ item.editor }} · {{ item.id.slice(-6) }}
            <b v-if="item.status === 'published' && item.hasDraft">有草稿</b>
          </small>
        </button>
      </div>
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
    <section
      class="panel editor"
      ref="editor"
      tabindex="-1"
      aria-label="编辑档案"
    >
      <div v-if="!cat && !error" class="empty">
        <div class="folder"><img :src="calico" alt="" /></div>
        <h1>
          {{
            busy
              ? "正在读取…"
              : page?.items.length
                ? "选择一份档案"
                : "没有可显示的档案"
          }}
        </h1>
        <p v-if="!busy">
          {{
            page?.items.length
              ? "从目录中选择猫咪，查看照片和资料。"
              : "试试调整筛选条件，或新建一份档案。"
          }}
        </p>
      </div>
      <template v-if="cat && form">
        <div class="row editor-head">
          <h1>{{ form.name || "未命名" }}</h1>
          <span class="version"
            >{{ labels[cat.status] }} · v{{ cat.version }}
            <b v-if="dirty">未保存</b><b v-else-if="cat.draft">有草稿</b>
          </span>
        </div>
        <small
          >档案 ID　<code>{{ cat.id }}</code></small
        >
        <fieldset :disabled="busy">
          <div class="row">
            <h3>基本资料</h3>
            <small>* 发布时必填</small>
          </div>
          <label
            >主名 *<input v-model="form.name" placeholder="最多 40 字"
          /></label>
          <div class="pair">
            <label
              >校区 *<select v-model="form.campusId">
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
              >花色 *<select
                v-model="form.coatColor"
                aria-describedby="coat-guide"
              >
                <option :value="null">请选择</option>
                <option v-for="c in config?.coatColors" :value="c.code">
                  {{ c.label }}
                </option>
              </select></label
            >
          </div>
          <small id="coat-guide">
            {{
              coat?.guide ||
              "请按远看最容易辨认的特征来选。优先看重点色、三花或玳瑁，再看主体颜色和明显条纹。"
            }}
          </small>
          <div class="pair">
            <label>
              性别
              <select v-model="form.gender">
                <option :value="null">未填写</option>
                <option
                  v-for="(label, code) in genders"
                  :key="code"
                  :value="code"
                >
                  {{ label }}
                </option>
              </select>
            </label>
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
          </div>
          <div v-if="lifeStatus.date" class="pair">
            <label
              >{{ lifeStatus.date
              }}<input type="date" v-model="form.statusDate"
            /></label>
            <label
              >{{ lifeStatus.note
              }}<input v-model="form.statusNote" maxlength="200"
            /></label>
          </div>
          <label class="row adoptable-field">
            <input
              v-model="form.adoptable"
              type="checkbox"
              :disabled="!canMarkAdoptable"
            />待领养
          </label>
          <h3>相册</h3>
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
          <label v-if="form.photoIds.length < maxPhotos"
            >上传照片<input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              @change="upload"
            /><small
              >可多选，还可添加
              {{ maxPhotos - form.photoIds.length }} 张，每张最多 10
              MiB。首张默认为封面，未上传时使用默认封面。</small
            ></label
          >
          <h3>辨认与日常</h3>
          <label
            >别名 (一行一个)<textarea
              rows="2"
              placeholder="每行一个，最多 12 个"
              v-model="aliases"
            />
          </label>
          <label>辨认特征<input v-model="form.marks" /></label>
          <label
            >出没地点<input v-model="form.location" maxlength="200"
          /></label>
          <div class="pair">
            <label>
              绝育情况
              <select v-model="form.neuterStatus">
                <option
                  v-for="(label, code) in neuterStatuses"
                  :key="code"
                  :value="code"
                >
                  {{ label }}
                </option>
              </select>
            </label>
            <label v-if="form.neuterStatus === 'neutered'">
              绝育时间<input type="date" v-model="form.neuterDate" />
            </label>
          </div>
          <div class="temperament-field">
            <label
              >性格<input
                ref="temperamentInput"
                v-model="form.temperament"
                maxlength="200"
            /></label>
            <details ref="temperamentPicker" @toggle="loadTemperaments">
              <summary>快捷填充</summary>
              <small v-if="loadingTemperaments" aria-live="polite"
                >正在读取性格选项…</small
              >
              <button
                v-else-if="temperamentError"
                type="button"
                @click="loadTemperaments"
              >
                重试读取性格选项
              </button>
              <small v-else-if="!temperamentOptions.length"
                >保存填写过性格的草稿后，这里会出现快捷选项。</small
              >
              <ul v-else class="temperament-options" aria-label="性格快捷选项">
                <li v-for="option in temperamentOptions" :key="option">
                  <button type="button" @click="pickTemperament(option)">
                    {{ option }}
                  </button>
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
          <label
            >备注<textarea v-model="form.notes" rows="3" maxlength="500" />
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
                >字段名称 *<input v-model="field.label" maxlength="40"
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
          <section class="custom-fields" aria-labelledby="relations-title">
            <div class="row">
              <h3 id="relations-title">关联猫咪</h3>
              <button
                type="button"
                :disabled="form.relations.length >= 50 || incompleteRelations"
                @click="addRelation"
              >
                添加关系
              </button>
            </div>
            <small
              >选填。关系只需录入一次，保存草稿后会在对方档案中自动显示反向关系。</small
            >
            <div
              v-for="(link, i) in form.relations"
              :key="link.targetCatId || 'new'"
              class="custom-field relation-edit"
            >
              <RelationTargetPicker
                :cat-id="cat.id"
                :campuses="campuses"
                :selected="relationTargets[link.targetCatId]"
                :excluded="[
                  ...form.relations.map((item) => item.targetCatId),
                  ...otherRelations
                    .filter((item) => item.ownerCatId)
                    .map((item) => item.targetCatId),
                ]"
                @pick="pickRelation(i, $event)"
              />
              <div class="relation-role">
                <label>
                  对方是这只猫的
                  <select
                    v-model="link.type"
                    @change="selectRelationType(link)"
                  >
                    <option v-for="role in roles" :key="role" :value="role">
                      {{ relationLabels[role] }}
                    </option>
                  </select>
                </label>
                <label v-if="link.type === 'custom'">
                  关系名称 *
                  <input
                    v-model="link.label"
                    maxlength="40"
                    placeholder="输入关系名称"
                  />
                </label>
              </div>
              <label v-if="link.type === 'custom'">
                反向关系名称
                <input
                  v-model="link.reverseLabel"
                  maxlength="40"
                  placeholder="留空则沿用关系名称"
                />
              </label>
              <label v-else>
                这只猫是对方的
                <select v-model="link.reverseType">
                  <option
                    v-for="role in reverseRoles(link.type)"
                    :key="role"
                    :value="role"
                  >
                    {{ relationLabels[role] }}
                  </option>
                </select>
              </label>
              <button
                type="button"
                aria-label="移除此关系"
                @click="form.relations.splice(i, 1)"
              >
                移除
              </button>
            </div>
            <div v-if="otherRelations.length" class="custom-fields">
              <h4>自动显示的关系</h4>
              <div
                v-for="link in otherRelations"
                :key="link.targetCatId"
                class="row"
              >
                <span
                  >{{ link.label ?? relationLabels[link.type] }} ·
                  {{ link.name || "未命名" }}</span
                >
                <button
                  v-if="link.ownerCatId"
                  type="button"
                  @click="open(link.ownerCatId)"
                >
                  前往档案编辑
                </button>
                <small v-else>由共同父母推导</small>
              </div>
            </div>
          </section>
          <div class="actions">
            <small v-if="dirty">先保存草稿，再预览发布</small>
            <button
              class="withdraw"
              v-if="cat.published"
              :disabled="dirty"
              @click="change('unpublish')"
            >
              下架
            </button>
            <button @click="open(cat.id)">重新读取</button>
            <button
              :class="{ primary: dirty }"
              :disabled="!dirty || incompleteRelations"
              @click="change('draft')"
            >
              保存草稿
            </button>
            <button
              :class="{ primary: !dirty }"
              :disabled="dirty || !cat.draft || !ready"
              @click="preview?.showModal()"
            >
              预览发布
            </button>
          </div>
        </fieldset>
        <dialog ref="preview" aria-labelledby="preview-title">
          <h2 id="preview-title">发布预览 · v{{ cat.version }}</h2>
          <div
            class="preview-body"
            tabindex="0"
            role="region"
            aria-label="公开档案内容"
          >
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
            <p v-if="form.gender">性别　{{ genders[form.gender] }}</p>
            <p>当前状态　{{ lifeStatus.label }}</p>
            <p v-if="canMarkAdoptable && form.adoptable">待领养</p>
            <p v-if="form.statusDate">
              {{ lifeStatus.date }}　{{ form.statusDate }}
            </p>
            <p v-if="form.statusNote">
              {{ lifeStatus.note }}　{{ form.statusNote }}
            </p>
            <p v-if="form.aliases.length">
              又名　{{ form.aliases.join("、") }}
            </p>
            <p v-if="form.marks">辨认特征　{{ form.marks }}</p>
            <p v-if="form.location">出没地点　{{ form.location }}</p>
            <p>绝育情况　{{ neuterStatuses[form.neuterStatus] }}</p>
            <p v-if="form.neuterStatus === 'neutered' && form.neuterDate">
              绝育时间　{{ form.neuterDate }}
            </p>
            <p v-if="form.temperament">性格　{{ form.temperament }}</p>
            <p v-if="form.bio"><strong>简介</strong><br />{{ form.bio }}</p>
            <p v-if="form.notes?.trim()">
              <strong>备注</strong><br />{{ form.notes.trim() }}
            </p>
            <template v-for="field in form.customFields" :key="field.label">
              <p v-if="field.value">
                <strong>{{ field.label }}</strong><br />{{ field.value }}
              </p>
            </template>
            <p v-if="form.relations.length">
              已录入的关系会在相关档案均公开后展示。
            </p>
            <p v-if="form.photoIds.length">请确认照片已获授权。</p>
            <p v-else>该档案将使用默认封面。</p>
          </div>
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
  margin: 0 auto;
  max-width: 1380px;
  display: grid;
  grid-template-columns: clamp(304px, 26vw, 364px) minmax(0, 1fr);
  gap: var(--gutter);
  align-items: start;
}
aside,
section,
dialog {
  min-width: 0;
  overflow-wrap: anywhere;
}
aside {
  position: sticky;
  top: var(--gutter);
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: calc(100dvh - 2 * var(--gutter));
  padding: 20px;
}
aside form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
aside form input {
  grid-column: 1 / -1;
  padding-right: 74px;
  grid-row: 1;
}
aside form button {
  grid-column: 2;
  grid-row: 1;
  justify-self: end;
  margin: 4px;
  min-height: 34px;
  padding: 5px 12px;
  border: none;
  border-radius: 9px;
  color: var(--accent-strong);
  background: var(--accent-soft);
}
aside form select {
  font-size: 14px;
}
.results {
  overflow: auto;
  min-height: 0;
  padding: 4px;
  margin: -4px;
}
.results p {
  padding: 24px 0;
  text-align: center;
  color: var(--muted);
}
.item {
  text-align: left;
  white-space: normal;
  display: grid;
  gap: 6px;
  width: 100%;
  padding: 14px 12px;
  border: none;
  font-weight: 400;
  overflow-wrap: anywhere;
}
.item + .item {
  margin-top: 2px;
}
.name-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 17px;
}
.publication {
  font-size: 13px;
  color: var(--muted);
  flex: none;
}
.published {
  color: var(--accent-strong);
}
.draft {
  color: #8a4d16;
}
.item[aria-current="true"] {
  background: var(--accent-soft);
  box-shadow: inset 4px 0 var(--accent);
}
.item b,
.version b {
  margin-left: 6px;
  color: #884316;
}
.editor {
  scroll-margin-top: 10px;
}
.editor:focus-visible {
  outline: 2px solid var(--accent);
}
.editor-head {
  margin-bottom: 6px;
}
.editor-head h1 {
  flex: 1 1 160px;
}
.version {
  font-size: 14px;
  color: var(--muted);
}
.empty {
  min-height: 56vh;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 10px;
  text-align: center;
}
.empty p {
  color: var(--muted);
}
.folder {
  width: 168px;
  height: 82px;
  background: var(--accent);
  border-radius: 16px;
  position: relative;
  margin: 70px auto 16px;
}
.folder::before {
  content: "";
  position: absolute;
  width: 76px;
  height: 36px;
  border-radius: 14px;
  background: var(--accent);
  top: -12px;
  left: 0;
}
.folder img {
  position: absolute;
  width: 125px;
  bottom: 71px;
  right: 3px;
}
fieldset {
  margin: 20px 0 0;
  border: 0;
  padding: 0;
  min-width: 0;
  display: grid;
  gap: 18px;
}
fieldset > h3,
.custom-fields,
fieldset > .row:first-child {
  border-top: 1px solid var(--line);
  padding-top: 22px;
  margin-top: 8px;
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
.adoptable-field {
  justify-self: start;
}
.actions {
  justify-content: flex-end;
  background: var(--surface);
  border-top: 1px solid var(--line);
  padding: 14px 0;
}
fieldset > .actions {
  position: sticky;
  bottom: 0;
  box-shadow: 0 -8px 18px var(--surface);
}
.actions small,
.withdraw {
  margin-right: auto;
}
.withdraw {
  color: var(--danger);
}

.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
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
.relation-edit {
  grid-template-columns: minmax(0, 1.4fr) repeat(2, minmax(0, 1fr)) auto;
}
.relation-role {
  display: grid;
  gap: 8px;
}
.photos:empty {
  display: none;
}
.photos img {
  display: block;
  width: 145px;
  height: 110px;
  object-fit: contain;
  background: var(--canvas);
  border-radius: 8px;
}
.photos button {
  padding: 4px 8px;
  font-size: 14px;
  margin-top: 6px;
}
dialog {
  width: min(92%, 510px);
  max-height: 90dvh;
  overflow: hidden;
  border: none;
  border-radius: 26px;
  padding: 20px 24px 8px;
  color: inherit;
}
dialog[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
}
.preview-body {
  overflow: auto;
  margin-top: 12px;
  padding-right: 6px;
  overscroll-behavior: contain;
}
.preview-body h1 {
  margin: 14px 0 6px;
}
.preview-body img {
  border-radius: 18px;
  margin: 0 0 12px;
  background: var(--canvas);
}
.preview-body strong {
  color: var(--accent-strong);
}
dialog::backdrop {
  background: #102a2677;
}
dialog img {
  display: block;
  width: 100%;
  max-height: 360px;
  object-fit: contain;
}
dialog p {
  white-space: pre-wrap;
  margin-bottom: 12px;
}
[role="status"],
[role="alert"] {
  position: sticky;
  bottom: 80px;
}
[role="status"]:not(:empty) {
  padding: 12px;
  color: var(--accent-strong);
  background: var(--accent-soft);
}
@media (max-width: 1260px) {
  .relation-edit {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .actions small {
    flex: 1 0 100%;
  }
}
@media (max-height: 550px) {
  aside {
    position: static;
    max-height: 520px;
  }
  fieldset > .actions {
    position: static;
  }
}
@media (max-width: 760px) {
  main {
    grid-template-columns: minmax(0, 1fr);
  }
  aside {
    position: static;
    max-height: min(520px, max(380px, 58vh));
    gap: 12px;
    padding: 16px;
  }
}
@media (max-width: 480px) {
  .actions {
    gap: 6px;
    justify-content: space-between;
  }
  .actions button {
    padding: 8px;
  }
  .withdraw {
    margin-right: 0;
  }
  .actions small {
    display: none;
  }
  .pair,
  .custom-field {
    grid-template-columns: minmax(0, 1fr);
  }
  .custom-field button {
    justify-self: end;
  }
}
@media (max-width: 370px) {
  [role="status"],
  [role="alert"] {
    bottom: 128px;
  }
  fieldset > .actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
