import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";
import { variables } from "../miniprogram/src/theme";
document.documentElement.style.cssText += ";" + variables();
createApp(App).mount("#app");
