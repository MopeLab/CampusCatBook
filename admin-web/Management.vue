<script setup lang="ts">
import {
  ref,
  computed,
  defineAsyncComponent,
  onMounted,
  onUnmounted,
} from "vue";
import { request, ApiError } from "./api";
import { useNotice } from "./useNotice";
import calico from "../miniprogram/src/assets/home/calico.svg";
import { palette, presets, variables } from "../miniprogram/src/theme";
import type { components } from "../generated/api";
import {
  kinds,
  diagnosticText,
  type SubmissionPage,
} from "../miniprogram/src/submissions";
import LogoUpload from "./LogoUpload.vue";
const SchoolCardEditor = defineAsyncComponent(
  () => import("./SchoolCardEditor.vue"),
);
type SchoolSettings = components["schemas"]["SchoolSettings"];
type SchoolInput = components["schemas"]["SchoolSettingsInput"];
type Campus = Omit<SchoolSettings["campuses"][number], "id"> & {
  id: string | null;
};
type Settings = Omit<SchoolSettings, "campuses"> & { campuses: Campus[] };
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
  message = useNotice(),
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
const initialIds = ref("");
const binding = ref<{
  name: string;
  path: string;
  version: number;
  text: string;
}>();
const parseIds = (text: string) => text.split(/\s+/).filter(Boolean);
async function readBindings(account?: Account) {
  const path = "/admin/auth/openids" + (account ? "?userId=" + account.id : "");
  const value = await request<{ openIds: string[]; version: number }>(path);
  current.value = "";
  binding.value = {
    name: account?.username ?? props.username,
    path,
    version: value.version,
    text: value.openIds.join("\n"),
  };
  baseline.value = JSON.stringify(binding.value);
}
function saveBindings() {
  const b = binding.value;
  if (
    !b ||
    !confirm(
      "保存后将撤销 " +
        b.name +
        " 的现有登录。确认这些微信用户可以编辑和发布内容？",
    )
  )
    return;
  run(async () => {
    try {
      await request(b.path, "PUT", {
        expectedVersion: b.version,
        openIds: parseIds(b.text),
        currentPassword: current.value,
      });
    } finally {
      current.value = "";
    }
    binding.value = undefined;
    if (b.name === props.username) emit("signedOut");
    else await users();
  }, "微信绑定已更新");
}
const objectId = ref(""),
  from = ref(""),
  until = ref(""),
  offset = ref(0);
const colors = computed(() =>
  palette(settings.value?.primaryColor, settings.value?.theme),
);
const selectedPreset = computed(() =>
  presets.find(
    (p) =>
      p.theme === settings.value?.theme &&
      p.color === settings.value?.primaryColor?.toUpperCase(),
  ),
);
function applyPreset(preset: (typeof presets)[number]) {
  if (!settings.value) return;
  settings.value.theme = preset.theme;
  settings.value.primaryColor = preset.color;
}
const currentSettings = computed(
  () => settings.value ?? images.value ?? cards.value ?? binding.value,
);
const dirty = computed(
  () =>
    currentSettings.value &&
    JSON.stringify(currentSettings.value) !== baseline.value,
);
type Card = components["schemas"]["SchoolCard"];
const areas = [
  { key: "home", label: "首页" },
  { key: "about", label: "关于页" },
] as const;
const keys = new WeakMap<Card, symbol>();
function cardKey(card: Card) {
  if (!keys.has(card)) keys.set(card, Symbol());
  return keys.get(card)!;
}
function moveCard(list: Card[], index: number, delta: number) {
  list.splice(index + delta, 0, ...list.splice(index, 1));
}
function removeCard(list: Card[], index: number) {
  if (
    confirm("删除「" + (list[index].title || "未命名卡片") + "」？保存后生效。")
  )
    list.splice(index, 1);
}
function areaError(list: Card[]) {
  const runs = list.flatMap((card) => card.body);
  if (runs.length > 768) return "本区域最多 768 个片段";
  if (runs.filter((run) => "imageId" in run).length > 24)
    return "本区域最多 24 张图片";
  return "";
}
const validCards = computed(
  () =>
    cards.value &&
    (cards.value.aboutLogo.mode !== "custom" || cards.value.aboutLogo.id) &&
    Object.values(cards.value.sections).every(
      (list) =>
        !areaError(list) &&
        list.every(
          (card) =>
            card.title.trim() &&
            [...card.title.trim()].length <= 60 &&
            card.body.length <= 256 &&
            card.body.reduce(
              (n, r) => n + ("text" in r ? [...r.text].length : 0),
              0,
            ) <= 4000,
        ),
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
  "user.wechat": "修改微信绑定",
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
  settings.value =
    save && value
      ? await request<SchoolSettings>("/admin/settings", "PUT", {
          expectedVersion: value.version,
          schoolName: value.schoolName,
          displayName: value.displayName,
          aboutFooter: value.aboutFooter,
          logoId: value.logoId,
          theme: value.theme,
          primaryColor: value.primaryColor,
          campuses: value.campuses.map(({ id, name, enabled }) => ({
            id,
            name,
            enabled,
          })),
        } satisfies SchoolInput)
      : await request<SchoolSettings>("/admin/settings");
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
const inbox = ref<SubmissionPage>();
async function submissions(before?: number) {
  const page = await request<SubmissionPage>(
    "/admin/submissions" + (before ? "?before=" + before : ""),
  );
  if (before && inbox.value) page.items.unshift(...inbox.value.items);
  inbox.value = page;
}
async function schoolCards(save = false) {
  const value = cards.value;
  cards.value =
    save && value
      ? await request("/admin/school-cards", "PUT", {
          expectedVersion: value.version,
          sections: value.sections,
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
      openIds: parseIds(initialIds.value),
    });
    initialIds.value = username.value = password.value = "";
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
  if (props.tab === "反馈与投稿") run(() => submissions());
  if (props.tab === "展示卡片") run(() => schoolCards());
  if (props.tab === "图片存储") run(() => imageSettings());
  binding.value = undefined;
  if (props.tab === "微信绑定") run(() => readBindings());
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
  <main class="panel" :class="{ narrow: images || tab === '修改密码' }">
    <div class="row">
      <h1>{{ tab }}</h1>
      <button v-if="tab !== '修改密码'" :disabled="busy" @click="reload">
        重新读取
      </button>
    </div>
    <section v-if="inbox" class="inbox">
      <p v-if="!inbox.items.length">暂时没有收到反馈或投稿。</p>
      <article v-for="record in inbox.items" :key="record.id" class="entry">
        <div class="row">
          <strong>{{ kinds[record.kind] }}</strong>
          <small>{{
            new Date(record.createdAt).toLocaleString("zh-CN")
          }}</small>
        </div>
        <h3>{{ record.title || "目击地点 · " + record.location }}</h3>
        <p v-if="record.content">{{ record.content }}</p>
        <div v-if="record.images.length" class="row">
          <a
            v-for="(id, index) in record.images"
            :key="id"
            :href="'/api/v1/admin/submissions/images/' + id"
            target="_blank"
            rel="noopener noreferrer"
          >
            <img
              loading="lazy"
              :src="'/api/v1/admin/submissions/images/' + id"
              :alt="'查看附件 ' + (index + 1)"
            />
          </a>
        </div>
        <p v-if="record.photoCredit">照片署名 · {{ record.photoCredit }}</p>
        <p v-if="record.contact">联系方式 · {{ record.contact }}</p>
        <details v-if="record.diagnostics">
          <summary>诊断信息</summary>
          <p>{{ diagnosticText(record.diagnostics) }}</p>
        </details>
      </article>
      <button
        v-if="inbox.next"
        :disabled="busy"
        @click="run(() => submissions(inbox?.next ?? undefined))"
      >
        加载更早的记录
      </button>
    </section>
    <fieldset :disabled="busy">
      <form
        v-if="cards"
        @submit.prevent="run(() => schoolCards(true), '卡片已保存')"
      >
        <section v-for="{ key, label } in areas" :key="key" class="card-area">
          <div class="row">
            <h2>{{ label }}</h2>
            <small>{{ cards.sections[key].length }} / 12</small>
            <button
              type="button"
              :disabled="cards.sections[key].length >= 12"
              @click="cards.sections[key].push({ title: '', body: [] })"
            >
              ＋ 添加卡片
            </button>
          </div>
          <div v-if="key === 'about'" class="row about-logo-settings">
            <label>
              首张卡片标识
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

          <small v-if="!cards.sections[key].length"
            >暂无卡片，访客看不到此区域。</small
          >
          <SchoolCardEditor
            v-for="(card, i) in cards.sections[key]"
            :key="cardKey(card)"
            v-model:title="card.title"
            v-model:body="card.body"
            :label="label + ' · ' + (i + 1)"
            :busy="busy"
            @uploading="busy = $event"
            @error="error = $event"
          >
            <div class="row">
              <button
                type="button"
                :disabled="i === 0"
                @click="moveCard(cards.sections[key], i, -1)"
              >
                上移
              </button>
              <button
                type="button"
                :disabled="i === cards.sections[key].length - 1"
                @click="moveCard(cards.sections[key], i, 1)"
              >
                下移
              </button>
              <button
                type="button"
                class="danger"
                @click="removeCard(cards.sections[key], i)"
              >
                删除
              </button>
            </div>
          </SchoolCardEditor>
          <small role="alert" v-if="areaError(cards.sections[key])">{{
            areaError(cards.sections[key])
          }}</small>
        </section>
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
        </div>
        <label>
          关于页底部说明（选填）
          <textarea
            v-model="settings.aboutFooter"
            rows="3"
            maxlength="300"
            placeholder="例如，图鉴由校内志愿者共同维护"
          />
          <small
            >显示在版本号上方，支持换行，最多 300
            字。留空时隐藏说明和分隔线。</small
          >
        </label>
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
        </div>
        <div class="appearance">
          <div class="palette">
            <div class="row">
              <h2 class="grow">小程序配色</h2>
              <button type="button" @click="applyPreset(presets[0])">
                恢复默认主题
              </button>
            </div>
            <div class="choices" role="group" aria-label="配色预设">
              <button
                type="button"
                v-for="p in presets"
                :key="p.name"
                :aria-pressed="selectedPreset === p"
                @click="applyPreset(p)"
              >
                <span class="swatch" :style="{ background: p.color }"></span>
                {{ p.name }}
              </button>
            </div>
            <div class="color-fields">
              <label
                >底色<select v-model="settings.theme">
                  <option value="default">柔白</option>
                  <option value="warm">暖米</option>
                </select></label
              >
              <div class="color-control">
                <label for="school-color">主色</label>
                <div>
                  <input
                    type="color"
                    id="school-color"
                    :value="colors.accent"
                    @input="
                      settings.primaryColor = (
                        $event.target as HTMLInputElement
                      ).value
                    "
                  />
                  <input
                    aria-label="主色十六进制色值"
                    v-model.trim="settings.primaryColor"
                    required
                    pattern="#[0-9a-fA-F]{6}"
                    maxlength="7"
                    placeholder="#236552"
                    spellcheck="false"
                  />
                </div>
              </div>
            </div>
            <small
              v-if="!/^#[0-9a-f]{6}$/i.test(settings.primaryColor)"
              role="alert"
              >输入 # 和六位十六进制色值，如 #236552。</small
            >
            <small v-else
              >可在预设基础上调整底色和主色。保存设置后，小程序重新读取配置时生效。</small
            >
          </div>
          <figure class="sample" :style="variables(colors)">
            <figcaption>
              {{ selectedPreset?.name ?? "自定义" }}配色预览
            </figcaption>
            <div class="sample-title">
              <div>
                <small v-if="settings.schoolName !== settings.displayName">{{
                  settings.schoolName
                }}</small>
                <strong>{{ settings.displayName || "校猫志" }}</strong>
              </div>
              <img
                v-if="settings.logoId"
                :src="'/api/v1/admin/media/' + settings.logoId + '/logo'"
                alt="学校标识"
              />
            </div>
            <div class="sample-day">今日猫猫<img :src="calico" alt="" /></div>
            <div class="sample-controls">
              <span>分类找猫</span><span>随机传送</span>
            </div>
          </figure>
        </div>
        <small>小程序登记名称和头像需要在微信公众平台修改。</small>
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
          >请参阅文档在服务端配置 OSS Bucket、地域和访问凭据。</small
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
      <form v-if="binding" @submit.prevent="saveBindings">
        <h2>{{ binding.name }} 的微信绑定</h2>
        <p>
          在本校小程序「关于」页连点 5 次版本号，长按复制
          OpenID。绑定后可在首页连点 3 次校名进入编辑模式。
        </p>
        <label
          >OpenID（每行一个，最多三个，清空可全部解绑）<textarea
            v-model="binding.text"
            rows="4"
            spellcheck="false"
          />
        </label>
        <label
          >输入当前登录账号 {{ props.username }} 的密码确认<input
            type="password"
            v-model="current"
            required
            autocomplete="current-password"
        /></label>
        <div class="row">
          <button class="primary" :disabled="!dirty">保存绑定</button>
          <button v-if="tab === '人员账号'" type="button" @click="reload">
            返回账号列表
          </button>
        </div>
      </form>
      <template v-else-if="tab === '人员账号'">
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
          <label
            >微信 OpenID（选填，每行一个，最多三个）<textarea
              rows="3"
              spellcheck="false"
              v-model="initialIds"
              placeholder="关于页连点 5 次版本号，长按复制"
            />
          </label>
          <button class="primary">创建账号</button>
        </form>
        <div class="entry" v-for="u in accounts">
          <div class="row">
            <strong class="grow">{{ u.username }}</strong>{{
              u.role === "Admin" ? "管理员" : "编辑员"
            }}
            ·
            {{ u.enabled ? "已启用" : "已停用" }}
            <button @click="run(() => readBindings(u))">微信绑定</button>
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
  margin: 0 auto;
  max-width: 1000px;
  overflow-wrap: anywhere;
}
main.narrow {
  max-width: 650px;
}
main > .row {
  padding-bottom: 20px;
  border-bottom: 1px solid var(--line);
}
fieldset,
form {
  display: grid;
  gap: 18px;
  min-width: 0;
  border: 0;
  padding: 0;
  margin: 24px 0 0;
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
.color-control {
  min-width: 0;
  display: grid;
  gap: 7px;
}
.color-control div {
  display: flex;
  gap: 6px;
}
.color-control input[type="color"] {
  height: 43px;
  width: 44px;
  flex: none;
}
.color-control input[pattern] {
  padding: 8px;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 440px) {
  .palette .color-fields {
    grid-template-columns: 1fr;
  }
}
.appearance {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(265px, 1fr);
  gap: 4%;
  border-top: 1px solid var(--line);
  padding-top: 24px;
  align-items: start;
}
.palette {
  display: grid;
  gap: 18px;
}
.choices,
.color-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.color-fields {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.choices button {
  display: flex;
  gap: 9px;
  align-items: center;
  justify-content: center;
  padding: 10px 4px;
  min-height: 54px;
}
.choices button[aria-pressed="true"] {
  background: var(--surface-soft);
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.swatch {
  width: 24px;
  height: 24px;
  border-radius: 50%;
}
.sample {
  border-radius: 24px;
  background: var(--paper);
  padding: 22px;
  margin: 0;
  border: 1px solid var(--line);
  color: var(--ink);
  overflow-wrap: anywhere;
  transition: background-color 0.2s;
}
figcaption {
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 15px;
}
.sample-title,
.sample-controls {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
}
.sample-title div {
  min-width: 0;
}
.sample-title strong {
  display: block;
  font-size: 24px;
}
.sample-day {
  border-radius: 18px 18px 0 0;
  padding: 20px 16px;
  margin: 18px 0 12px;
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 700;
  position: relative;
  transition: background-color 0.2s;
}
.sample-day img {
  position: absolute;
  bottom: -8px;
  right: 3%;
  width: min(50%, 120px);
}
.sample-controls span {
  text-align: center;
  border-radius: 14px;
  padding: 14px 0;
  background: var(--accent-soft);
  font-size: 14px;
  color: var(--ink);
  flex: 1;
  font-weight: 600;
}
@media (max-width: 790px) {
  .appearance {
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }
  .sample {
    padding: 18px;
  }
  .choices button {
    flex-wrap: wrap;
    gap: 6px;
  }
  .swatch {
    width: 20px;
    height: 20px;
  }
}
.sample-title img,
.about-logo-settings img {
  flex: none;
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
.inbox,
.inbox article,
.card-area {
  display: grid;
  gap: 14px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.inbox {
  gap: 28px;
}
.inbox strong {
  color: var(--accent);
}
.inbox p {
  white-space: pre-wrap;
  line-height: 1.8;
}
.inbox summary {
  cursor: pointer;
  color: var(--muted);
}
.inbox img {
  width: 104px;
  height: 104px;
  border-radius: 14px;
  object-fit: cover;
}
.entry {
  border-top: 1px solid var(--line);
  padding-top: 18px;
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
