<script setup lang="ts">
import {
  ref,
  computed,
  defineAsyncComponent,
  onMounted,
  onUnmounted,
} from "vue";
import { request, ApiError } from "./api";
import { palette } from "../miniprogram/src/theme";
import type { components } from "../generated/api";
import LogoUpload from "./LogoUpload.vue";
const SchoolCardEditor = defineAsyncComponent(
  () => import("./SchoolCardEditor.vue"),
);
type Campus = {
  id: string | null;
  name: string;
  enabled: boolean;
  used: boolean;
  published: number;
};
type Settings = Omit<
  components["schemas"]["Config"],
  | "coatColors"
  | "campuses"
  | "imageProvider"
  | "notice"
  | "about"
  | "aboutLogoId"
> & { campuses: Campus[] };
type ImageSettings = {
  version: number;
  provider: "local" | "oss";
  cacheEnabled: boolean;
  cacheSeconds: number;
  ossConfigured: boolean;
};
type Account = {
  id: string;
  username: string;
  role: string;
  enabled: boolean;
  version: number;
};
type Events = {
  items: {
    time: string;
    username: string;
    action: string;
    version: number;
    objectId: string;
  }[];
  hasMore: boolean;
};
const props = defineProps<{ tab: string; username: string }>();
const emit = defineEmits<{ move: [string]; signedOut: [] }>();
const busy = ref(false),
  message = ref(""),
  error = ref(""),
  baseline = ref("");
const settings = ref<Settings>(),
  cards = ref<components["schemas"]["SchoolCards"]>(),
  images = ref<ImageSettings>(),
  accounts = ref<Account[]>([]),
  events = ref<Events>();
const username = ref(""),
  password = ref(""),
  role = ref("Editor"),
  current = ref("");
const objectId = ref(""),
  from = ref(""),
  until = ref(""),
  offset = ref(0);
const colors = computed(() =>
  palette(settings.value?.primaryColor, settings.value?.theme),
);
const currentSettings = computed(
  () => settings.value ?? images.value ?? cards.value,
);
const dirty = computed(
  () =>
    currentSettings.value &&
    JSON.stringify(currentSettings.value) !== baseline.value,
);
const validCards = computed(
  () =>
    cards.value &&
    (cards.value.aboutLogo.mode !== "custom" || cards.value.aboutLogo.id) &&
    [cards.value.notice, cards.value.about].every(
      (card) =>
        card.title.trim() &&
        [...card.title.trim()].length <= 60 &&
        card.body.length <= 256 &&
        card.body.reduce((sum, run) => sum + [...run.text].length, 0) <= 4000,
    ),
);
const aboutLogoPreview = computed(() => {
  const value = cards.value;
  if (value?.aboutLogo.mode === "custom" && value.aboutLogo.id)
    return `/api/v1/admin/media/${value.aboutLogo.id}/logo`;
  if (value?.aboutLogo.mode === "school" && value.schoolLogoId)
    return `/api/v1/media/${value.schoolLogoId}/logo`;
  return "";
});
const actions: Record<string, string> = {
  publish: "发布档案",
  unpublish: "下架档案",
  "user.create": "创建账号",
  "user.disable": "停用账号",
  "user.update": "调整账号",
  "user.password": "修改密码",
  "settings.update": "修改设置",
  "school_cards.update": "修改展示卡片",
  "image_settings.update": "修改图片存储",
  "campus.create": "新增校区",
  "campus.update": "调整校区",
  "campus.delete": "删除校区",
};
function leave() {
  return !busy.value && (!dirty.value || confirm("放弃未保存的设置？"));
}
defineExpose({ leave });
function guard(e: BeforeUnloadEvent) {
  if (dirty.value || busy.value) e.preventDefault();
}
async function run(task: () => Promise<void>, success = "") {
  if (busy.value) return;
  busy.value = true;
  message.value = error.value = "";
  try {
    await task();
    message.value = success;
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : "请求失败，请重试";
  } finally {
    busy.value = false;
  }
}
async function school(save = false) {
  const value = settings.value;
  const next = save
    ? await request<Settings>("/admin/settings", "PUT", {
        ...value,
        expectedVersion: value!.version,
      })
    : await request<Settings>("/admin/settings");
  next.primaryColor = palette(next.primaryColor, next.theme).accent;
  settings.value = next;
  baseline.value = JSON.stringify(settings.value);
}
async function imageSettings(save = false) {
  const value = images.value;
  images.value =
    save && value
      ? await request<ImageSettings>("/admin/image-settings", "PUT", {
          expectedVersion: value.version,
          provider: value.provider,
          cacheEnabled: value.cacheEnabled,
          cacheSeconds: value.cacheSeconds,
        })
      : await request<ImageSettings>("/admin/image-settings");
  baseline.value = JSON.stringify(images.value);
}
async function schoolCards(save = false) {
  const value = cards.value;
  cards.value =
    save && value
      ? await request("/admin/school-cards", "PUT", {
          expectedVersion: value.version,
          notice: value.notice,
          about: value.about,
          aboutLogo: value.aboutLogo,
        })
      : await request("/admin/school-cards");
  baseline.value = JSON.stringify(cards.value);
}
async function users() {
  accounts.value = await request<Account[]>("/admin/users");
}
function add() {
  run(async () => {
    await request("/admin/users", "POST", {
      username: username.value,
      password: password.value,
      role: role.value,
    });
    username.value = password.value = "";
    await users();
  }, "账号已创建");
}
function update(u: Account, changeRole: boolean) {
  if (
    !confirm(
      "调整 " + u.username + " 的权限或状态将撤销其所有登录会话，确定继续？",
    )
  )
    return;
  run(async () => {
    await request("/admin/users/" + u.id, "PUT", {
      expectedVersion: u.version,
      enabled: changeRole ? u.enabled : !u.enabled,
      role: changeRole ? (u.role === "Admin" ? "Editor" : "Admin") : u.role,
    });
    if (u.username === props.username) emit("signedOut");
    else await users();
  }, "账号已更新");
}
function changePassword() {
  run(async () => {
    await request("/admin/auth/change-password", "POST", {
      currentPassword: current.value,
      newPassword: password.value,
    });
    emit("signedOut");
  });
}
async function query(start = 0) {
  const params = new URLSearchParams({ offset: String(start) });
  if (objectId.value) params.set("objectId", objectId.value);
  if (from.value) params.set("from", new Date(from.value).toISOString());
  if (until.value) params.set("until", new Date(until.value).toISOString());
  events.value = await request<Events>("/admin/audit-events?" + params);
  offset.value = start;
}
function reload() {
  if (!leave()) return;
  if (props.tab === "学校设置") run(() => school());
  if (props.tab === "展示卡片") run(() => schoolCards());
  if (props.tab === "图片存储") run(() => imageSettings());
  if (props.tab === "人员账号") run(users);
  if (props.tab === "操作记录") run(() => query());
}
onMounted(() => {
  window.addEventListener("beforeunload", guard);
  reload();
});
onUnmounted(() => window.removeEventListener("beforeunload", guard));
</script>
<template>
  <main class="panel">
    <div class="row">
      <h1>{{ tab }}</h1>
      <button v-if="tab !== '修改密码'" :disabled="busy" @click="reload">
        重新读取
      </button>
    </div>
    <fieldset :disabled="busy">
      <form
        v-if="cards"
        @submit.prevent="run(() => schoolCards(true), '卡片已保存')"
      >
        <SchoolCardEditor
          label="注意事项"
          v-model:title="cards.notice.title"
          v-model:body="cards.notice.body"
          :busy="busy"
        />
        <SchoolCardEditor
          label="关于卡片"
          v-model:title="cards.about.title"
          v-model:body="cards.about.body"
          :busy="busy"
        >
          <div class="row about-logo-settings">
            <label>
              关于标识来源
              <select
                v-model="cards.aboutLogo.mode"
                @change="cards.aboutLogo.id = null"
              >
                <option value="school">沿用学校标识</option>
                <option value="custom">自定义标识</option>
                <option value="none">隐藏标识</option>
              </select>
            </label>
            <img
              v-if="aboutLogoPreview"
              :src="aboutLogoPreview"
              alt="关于标识预览"
            />
            <LogoUpload
              v-if="cards.aboutLogo.mode === 'custom'"
              label="上传关于标识"
              purpose="about-logo"
              @uploading="busy = $event"
              @uploaded="cards.aboutLogo.id = $event"
            />
          </div>
        </SchoolCardEditor>
        <button class="primary" :disabled="!dirty || !validCards">
          保存卡片
        </button>
      </form>
      <form
        v-if="settings"
        @submit.prevent="run(() => school(true), '设置已保存')"
      >
        <div class="grid">
          <label
            >学校全称<input required v-model.trim="settings.schoolName"
          /></label>
          <label
            >图鉴名称<input required v-model.trim="settings.displayName"
          /></label>
          <label
            >主题<select v-model="settings.theme">
              <option value="default">默认</option>
              <option value="warm">暖色</option>
            </select></label
          >
          <label
            >主色<input type="color" v-model="settings.primaryColor"
          /></label>
        </div>
        <div class="row">
          <LogoUpload
            label="学校标识"
            @uploading="busy = $event"
            @uploaded="settings.logoId = $event"
          />
          <button
            type="button"
            v-if="settings.logoId"
            @click="settings.logoId = null"
          >
            移除标识
          </button>
          <button
            type="button"
            @click="
              settings.theme = 'default';
              settings.primaryColor = palette().accent;
            "
          >
            恢复默认主题
          </button>
        </div>
        <div class="sample" :style="{ background: colors.paper }">
          <div :style="{ background: colors.accent, color: colors.onAccent }">
            {{ settings.displayName }}
          </div>
          <div class="row">
            <img
              v-if="settings.logoId"
              :src="'/api/v1/admin/media/' + settings.logoId + '/logo'"
              alt="学校标识"
            />{{ settings.schoolName }}
          </div>
        </div>
        <small
          >预览仅影响图鉴展示。微信登记名称和合法域名在微信平台管理。</small
        >
        <h2>校区</h2>
        <p>停用前，先打开该校区的公开档案，切换到其他校区并逐一确认发布。</p>
        <div v-for="(c, i) in settings.campuses" class="entry">
          <div class="row">
            <input
              class="grow"
              :aria-label="'校区名称 ' + (i + 1)"
              required
              v-model.trim="c.name"
              placeholder="校区名称"
            />
            <label class="row"
              ><input
                type="checkbox"
                v-model="c.enabled"
                :disabled="c.published > 0"
              />启用</label
            >
            <button
              type="button"
              :disabled="!i"
              @click="
                settings.campuses.splice(
                  i - 1,
                  0,
                  ...settings.campuses.splice(i, 1),
                )
              "
            >
              上移
            </button>
            <button
              type="button"
              :disabled="i === settings.campuses.length - 1"
              @click="
                settings.campuses.splice(
                  i + 1,
                  0,
                  ...settings.campuses.splice(i, 1),
                )
              "
            >
              下移
            </button>
            <button
              type="button"
              v-if="!c.used"
              @click="settings.campuses.splice(i, 1)"
            >
              删除
            </button>
            <button
              type="button"
              v-if="c.published && c.id"
              @click="emit('move', c.id)"
            >
              迁出 {{ c.published }} 份公开档案
            </button>
          </div>
          <small v-if="c.id">{{ c.id }}</small>
        </div>
        <div class="row">
          <button
            type="button"
            @click="
              settings.campuses.push({
                id: null,
                name: '',
                enabled: true,
                used: false,
                published: 0,
              })
            "
          >
            新增校区
          </button>
          <button class="primary" :disabled="!dirty">保存设置</button>
        </div>
      </form>
      <form
        v-if="images"
        @submit.prevent="run(() => imageSettings(true), '图片存储设置已保存')"
      >
        <label>
          图片存储方式
          <select v-model="images.provider">
            <option value="local">本地存储</option>
            <option value="oss" :disabled="!images.ossConfigured">
              阿里云 OSS
            </option>
          </select>
        </label>
        <small v-if="!images.ossConfigured"
          >请在服务端配置 OSS Bucket、地域和访问凭据。</small
        >
        <small>切换前请手动复制已有图片至目标存储，并保留目录和文件名。</small>
        <label class="row">
          <input v-model="images.cacheEnabled" type="checkbox" />缓存公开图片
        </label>
        <label>
          缓存周期（秒）
          <input
            v-model.number="images.cacheSeconds"
            type="number"
            min="1"
            max="3600"
            required
            :disabled="!images.cacheEnabled"
          />
        </label>
        <button class="primary" :disabled="!dirty">保存图片设置</button>
      </form>
      <template v-if="tab === '人员账号'">
        <form @submit.prevent="add">
          <div class="grid">
            <label
              >新账号<input required v-model.trim="username" autocomplete="off"
            /></label>
            <label
              >初始密码<input
                required
                type="password"
                autocomplete="new-password"
                minlength="8"
                maxlength="256"
                v-model="password"
            /></label>
            <label
              >角色<select v-model="role">
                <option value="Editor">编辑员</option>
                <option value="Admin">管理员</option>
              </select></label
            >
          </div>
          <small
            >密码为 8 至 256
            位，须含大小写字母和数字。编辑员可直接发布与下架档案。</small
          >
          <button class="primary">创建账号</button>
        </form>
        <div class="entry" v-for="u in accounts">
          <div class="row">
            <strong class="grow">{{ u.username }}</strong>{{
              u.role === "Admin" ? "管理员" : "编辑员"
            }}
            ·
            {{ u.enabled ? "已启用" : "已停用" }}
            <button @click="update(u, true)">
              改为{{ u.role === "Admin" ? "编辑员" : "管理员" }}
            </button>
            <button @click="update(u, false)">
              {{ u.enabled ? "停用" : "启用" }}
            </button>
          </div>
          <small>{{ u.id }}</small>
        </div>
      </template>
      <template v-if="tab === '操作记录'">
        <form @submit.prevent="run(() => query())">
          <label
            >对象 ID<input v-model.trim="objectId" placeholder="留空查看全部"
          /></label>
          <div class="grid">
            <label>起始时间<input type="datetime-local" v-model="from" /></label
            ><label
              >截止时间（不含）<input type="datetime-local" v-model="until"
            /></label>
          </div>
          <button>查询记录</button>
        </form>
        <p v-if="events && !events.items.length">没有匹配记录</p>
        <div class="entry" v-for="event in events?.items">
          <strong>{{ actions[event.action] || event.action }}</strong> ·
          {{ event.username }} · {{ new Date(event.time).toLocaleString() }}
          <br /><small>{{ event.objectId }} · v{{ event.version }}</small>
        </div>
        <div class="row" v-if="offset || events?.hasMore">
          <button :disabled="!offset" @click="run(() => query(offset - 50))">
            上一页</button
          ><button
            :disabled="!events?.hasMore"
            @click="run(() => query(offset + 50))"
          >
            下一页
          </button>
        </div>
      </template>
      <form v-if="tab === '修改密码'" @submit.prevent="changePassword">
        <label
          >原密码<input
            type="password"
            autocomplete="current-password"
            v-model="current"
            required
        /></label>
        <label
          >新密码<input
            type="password"
            autocomplete="new-password"
            v-model="password"
            minlength="8"
            maxlength="256"
            required
        /></label>
        <small
          >密码为 8 至 256 位，须含大小写字母和数字。修改后需要重新登录。</small
        >
        <button class="primary">确认修改</button>
      </form>
    </fieldset>
    <p role="alert" v-if="error">{{ error }}</p>
    <p role="status">{{ busy ? "处理中…" : message }}</p>
  </main>
</template>
<style scoped>
main {
  margin: 30px auto;
  width: min(92%, 880px);
  overflow-wrap: anywhere;
}
fieldset,
form {
  display: grid;
  gap: 18px;
  min-width: 0;
  border: 0;
  padding: 0;
  margin: 18px 0;
}
form {
  margin: 0;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 16px;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.grow,
h1 {
  flex: 1 1 180px;
}
input {
  min-width: 0;
}
input[type="color"] {
  height: 46px;
}
.sample {
  border-radius: 12px;
  overflow: hidden;
  max-width: 400px;
}
.sample div {
  padding: 12px 20px;
}
.sample img,
.about-logo-settings img {
  width: 54px;
  height: 54px;
  object-fit: cover;
  border-radius: 50%;
  background: var(--accent-soft);
}
.about-logo-settings {
  margin: 2px 0;
  align-items: flex-end;
}
.entry {
  border-top: 1px solid var(--line);
  padding-top: 12px;
}
small {
  color: var(--muted);
}
form > button {
  justify-self: start;
}
[role="status"]:not(:empty),
[role="alert"] {
  position: sticky;
  bottom: 0;
  padding: 12px;
}
[role="status"]:not(:empty) {
  background: var(--accent-soft);
}
</style>
