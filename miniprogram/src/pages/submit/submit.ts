import { appearance } from "../../api";
import { base, build } from "../../env";
import { message, send } from "../../editor";
import {
  kinds,
  diagnosticGroups,
  type Diagnostics,
  type Submission,
} from "../../submissions";

async function networkType() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve("unknown"), 1500);
    });
    return await Promise.race([
      wx.getNetworkType().then(({ networkType }) => networkType || "unknown"),
      timeout,
    ]);
  } catch {
    return "unknown";
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function diagnosticInfo(renderer: string): Promise<Diagnostics> {
  const device = wx.getDeviceInfo();
  const app = wx.getAppBaseInfo();
  const win = wx.getWindowInfo?.();
  const safe = win?.safeArea;
  const metrics = {
    screenWidth: win?.screenWidth,
    screenHeight: win?.screenHeight,
    windowWidth: win?.windowWidth,
    windowHeight: win?.windowHeight,
    pixelRatio: win?.pixelRatio,
    statusBarHeight: win?.statusBarHeight,
    screenTop: win?.screenTop,
    safeAreaLeft: safe?.left,
    safeAreaTop: safe?.top,
    safeAreaRight: safe?.right,
    safeAreaBottom: safe?.bottom,
    safeAreaWidth: safe?.width,
    safeAreaHeight: safe?.height,
    fontSizeSetting: app.fontSizeSetting,
    fontSizeScaleFactor: app.fontSizeScaleFactor,
  };
  const info: Diagnostics = {
    brand: device.brand,
    model: device.model,
    system: device.system,
    platform: device.platform,
    wechat: app.version,
    sdk: app.SDKVersion,
    version: wx.getAccountInfoSync().miniProgram.version || build.version,
    renderer,
    networkType: await networkType(),
  };
  for (const key of Object.keys(metrics) as (keyof typeof metrics)[]) {
    if (Number.isFinite(metrics[key])) info[key] = String(metrics[key]);
  }
  return info;
}
function uploadImage(filePath: string) {
  return new Promise<string>((resolve, reject) => {
    wx.uploadFile({
      url: base + "/submissions/images",
      name: "file",
      filePath,
      success(r) {
        try {
          const data = JSON.parse(r.data);
          if (r.statusCode === 200 && data.id) resolve(data.id);
          else reject(Error(data.title || "上传失败，请重试"));
        } catch {
          reject(Error("上传失败，请重试"));
        }
      },
      fail: reject,
    });
  });
}
const types = ["work", "app", "other"] as const;
type Change = WechatMiniprogram.CustomEvent<{ value: string }>;
Page({
  data: {
    style: appearance().style,
    cat: false,
    typeIndex: 0,
    categories: types.map((key) => kinds[key]),
    kind: "work" as Submission["kind"],
    title: "",
    content: "",
    location: "",
    contact: "",
    photoCredit: "",
    include: false,
    previewOpen: false,
    groups: [] as ReturnType<typeof diagnosticGroups>,
    reading: false,
    paths: [] as string[],
    busy: false,
    progress: "",
    error: "",
  },
  info: null as Promise<Diagnostics> | null,
  alive: true,
  onLoad(options) {
    if (options.type === "cat") {
      this.setData({ cat: true, kind: "known" });
      wx.setNavigationBarTitle({ title: "猫猫目击投稿" });
    }
  },
  onUnload() {
    this.alive = false;
  },
  category(e: Change) {
    const typeIndex = Number(e.detail.value);
    this.info = null;
    this.setData({
      typeIndex,
      kind: types[typeIndex],
      include: false,
      groups: [],
      reading: false,
    });
  },
  radio(e: Change) {
    this.setData({ kind: e.detail.value === "known" ? "known" : "unknown" });
  },
  input(e: Change) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },
  toggle(e: WechatMiniprogram.CustomEvent<{ value: string[] }>) {
    this.setData({ include: e.detail.value.length > 0 });
  },
  diagnostics() {
    if (!this.info) {
      const stack = getCurrentPages();
      const origin = stack[stack.length - 2];
      this.info = diagnosticInfo(
        origin?.route === "pages/about/about"
          ? origin.renderer || this.renderer
          : this.renderer,
      );
    }
    return this.info;
  },
  closePreview() {
    this.setData({ previewOpen: false });
  },
  async previewInfo() {
    if (this.data.kind !== "app" || this.data.reading || this.data.busy) return;
    this.setData({ reading: true });
    const snapshot = this.diagnostics();
    try {
      const groups = diagnosticGroups(await snapshot);
      if (this.alive && snapshot === this.info)
        this.setData({ previewOpen: true, groups, reading: false });
    } catch {
      if (this.alive && snapshot === this.info) {
        this.info = null;
        this.setData({ reading: false });
        message(Error("无法读取诊断信息"));
      }
    }
  },
  async choose() {
    const count = 9 - this.data.paths.length;
    if (!count || this.data.busy) return;
    try {
      const { tempFiles } = await wx.chooseMedia({
        count,
        mediaType: ["image"],
        sizeType: ["original"],
      });
      const files = tempFiles.filter(
        (f) => f.size > 0 && f.size < 10 * 1024 * 1024,
      );
      this.setData({
        paths: [...this.data.paths, ...files.map((f) => f.tempFilePath)].slice(
          0,
          9,
        ),
        error:
          files.length === tempFiles.length
            ? ""
            : "已跳过空文件或达到 10 MB 的图片。",
      });
    } catch (e) {
      if (!String((e as { errMsg?: string }).errMsg).includes("cancel"))
        message(e);
    }
  },
  remove(e: WechatMiniprogram.TouchEvent) {
    if (!this.data.busy)
      this.setData({
        paths: this.data.paths.filter(
          (_, i) => i !== Number(e.currentTarget.dataset.index),
        ),
      });
  },
  preview(e: WechatMiniprogram.TouchEvent) {
    wx.previewImage({
      urls: this.data.paths,
      current: e.currentTarget.dataset.path,
    });
  },
  async submit() {
    const {
      busy,
      cat,
      kind,
      title,
      location,
      content,
      contact,
      photoCredit,
      paths,
      include,
    } = this.data;
    if (busy || this.data.reading) return;
    if (cat ? !location.trim() : !title.trim() || !content.trim())
      return message(Error(cat ? "请填写目击地点" : "请填写标题和内容"));
    this.setData({ busy: true, error: "" });
    try {
      const diagnostics =
        kind === "app" && include ? await this.diagnostics() : undefined;
      if (!this.alive) return;
      const images: string[] = [];
      for (const path of paths) {
        this.setData({
          progress: "正在上传 " + (images.length + 1) + " / " + paths.length,
        });
        images.push(await uploadImage(path));
        if (!this.alive) return;
      }
      this.setData({ progress: "正在提交…" });
      await send(
        "/submissions",
        "POST",
        {
          kind,
          title,
          location,
          content,
          contact,
          images,
          ...(cat && photoCredit.trim()
            ? { photoCredit: photoCredit.trim() }
            : {}),
          ...(diagnostics ? { diagnostics } : {}),
        },
        false,
      );
      if (this.alive)
        wx.showModal({
          title: "提交成功",
          content: cat
            ? "感谢您提供的信息！我们会认真阅读。"
            : "谢谢您的建议！我们会认真阅读。",
          showCancel: false,
          complete: () => wx.switchTab({ url: "/pages/about/about" }),
        });
    } catch (e) {
      if (this.alive)
        this.setData({
          busy: false,
          error: e instanceof Error ? e.message : "网络异常，请稍后重试",
        });
    }
  },
});
