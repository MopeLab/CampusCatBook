<script setup lang="ts">
import { ref, onMounted } from "vue";
import Workspace from "./Workspace.vue";
import Management from "./Management.vue";
const workspace = ref<{ leave(): boolean }>();
const admin = ref(false),
  tab = ref("猫咪档案"),
  campus = ref("");
function go(name: string, id = "") {
  if (name === tab.value || !workspace.value?.leave()) return;
  tab.value = name;
  campus.value = id;
  if (id) history.replaceState(null, "", location.pathname);
}
import { request, ApiError } from "./api";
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
  <header>
    <strong>校猫志</strong><span>档案管理</span
    ><template v-if="staff"
      ><span class="account">{{ staff }}</span
      ><button :disabled="busy" @click="session('logout')">
        退出登录
      </button></template
    >
  </header>
  <p v-if="error" role="alert">{{ error }}</p>
  <form class="login panel" v-if="!staff" @submit.prevent="session('login')">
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
    <button class="primary" :disabled="busy">
      {{ busy ? "请稍候" : "登录" }}
    </button>
  </form>
  <template v-else>
    <nav aria-label="管理功能">
      <button
        v-for="name in admin
          ? [
              '猫咪档案',
              '展示卡片',
              '学校设置',
              '图片存储',
              '人员账号',
              '操作记录',
              '修改密码',
            ]
          : ['猫咪档案', '展示卡片', '修改密码']"
        :disabled="busy"
        :aria-current="name === tab"
        @click="go(name)"
      >
        {{ name }}
      </button>
    </nav>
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
  </template>
</template>
