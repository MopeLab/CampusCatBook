<script setup lang="ts">
import { ref, onMounted } from "vue";
import Workspace from "./Workspace.vue";
const workspace = ref<InstanceType<typeof Workspace>>();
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
    staff.value = (
      await request<{ username: string }>("/admin/auth/me")
    ).username;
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
  <Workspace v-else ref="workspace" :inert="busy" />
</template>
