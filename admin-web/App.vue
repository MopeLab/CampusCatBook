<script setup lang="ts">
import { ref, onMounted } from "vue";
import calico from "../miniprogram/src/assets/home/calico.svg";
import { request, ApiError } from "./api";
import Workspace from "./Workspace.vue";
import Management from "./Management.vue";
const navigation = [
  {
    name: "猫咪档案",
    path: "M3 19V5l5 3q4-2 8 0l5-3v14q-9 5-18 0Z M8 13v1m8-1v1m-5 2h2",
  },
  { name: "反馈与投稿", path: "M3 5h18v14H3zM3 6l9 7 9-7" },
  { name: "展示卡片", path: "M3 6h18v14H3zM7 3h10M7 11h10M7 15h6" },
  {
    name: "学校设置",
    admin: true,
    path: "M2 9l10-6 10 6H2Zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20",
  },
  {
    name: "图片存储",
    admin: true,
    path: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l5-5 4 4 4-6 5 7M9 8h.1",
  },
  {
    name: "人员账号",
    admin: true,
    path: "M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-11 12a7 6 0 0 1 14 0M16 5q6 2 1 7m0 3q4 1 5 5",
  },
  {
    name: "操作记录",
    admin: true,
    path: "M3 10a9 9 0 1 1 1 7M2 5v6h6m4-4v6l4 2",
  },
  { name: "微信绑定", path: "M8 5H5v14h14V5h-3M9 4h6v4H9zM8 14l3 2 5-5" },
  { name: "修改密码", path: "M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3m-5 4v3" },
];
const workspace = ref<{ leave(): boolean }>();
const admin = ref(false),
  tab = ref("猫咪档案"),
  campus = ref("");
function go(name: string, id = "") {
  if (name === tab.value || !workspace.value?.leave()) return;
  tab.value = name;
  window.scrollTo(0, 0);
  campus.value = id;
  if (id) history.replaceState(null, "", location.pathname);
}
const username = ref(""),
  password = ref(""),
  staff = ref(""),
  error = ref(""),
  busy = ref(true);
async function session(action: "check" | "login" | "logout") {
  if (action === "logout" && !workspace.value?.leave()) return;
  busy.value = true;
  error.value = "";
  try {
    if (action === "login")
      await request("/admin/auth/login", "POST", {
        username: username.value,
        password: password.value,
      });
    if (action === "logout") {
      await request("/admin/auth/logout", "POST");
      staff.value = "";
      return;
    }
    const me = await request<{ username: string; isAdmin: boolean }>(
      "/admin/auth/me",
    );
    staff.value = me.username;
    admin.value = me.isAdmin;
    tab.value = "猫咪档案";
    campus.value = "";
  } catch (e) {
    if (!(action === "check" && e instanceof ApiError && e.status === 401))
      error.value = e instanceof ApiError ? e.message : "无法连接服务，请重试";
  } finally {
    password.value = "";
    busy.value = false;
  }
}
onMounted(() => session("check"));
</script>
<template>
  <main v-if="!staff" class="welcome">
    <div class="login">
      <div class="book-title">
        <strong>校猫志</strong><img :src="calico" alt="" />
      </div>
      <form @submit.prevent="session('login')">
        <h1>登录管理后台</h1>
        <label
          >账号<input required autocomplete="username" v-model.trim="username"
        /></label>
        <label
          >密码<input
            type="password"
            required
            autocomplete="current-password"
            v-model="password"
        /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <button class="primary" :disabled="busy">
          {{ busy ? "请稍候" : "登录" }}
        </button>
      </form>
    </div>
  </main>
  <div v-else class="studio">
    <header class="rail">
      <div class="book-title">
        <strong>校猫志</strong><img :src="calico" alt="" />
      </div>
      <nav aria-label="管理功能">
        <button
          v-for="item in navigation.filter((n) => !n.admin || admin)"
          :key="item.name"
          :disabled="busy"
          :aria-current="item.name === tab"
          @click="go(item.name)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path :d="item.path" />
          </svg>
          {{ item.name }}
        </button>
      </nav>
      <div class="account">
        <div>
          <strong>{{ staff }}</strong><small>{{
            admin ? "管理员" : "编辑员"
          }}</small>
        </div>
        <button :disabled="busy" @click="session('logout')">退出登录</button>
      </div>
    </header>
    <div class="desk">
      <p v-if="error" role="alert">{{ error }}</p>
      <Workspace
        v-if="tab === '猫咪档案'"
        ref="workspace"
        :inert="busy"
        :initial-campus="campus"
      />
      <Management
        v-else
        ref="workspace"
        :key="tab"
        :tab="tab"
        :username="staff"
        :inert="busy"
        @move="(id) => go('猫咪档案', id)"
        @signed-out="staff = ''"
      />
    </div>
  </div>
</template>
