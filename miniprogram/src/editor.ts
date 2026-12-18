import { base } from "./env";

type Session = { token: string; userId: string; expiresIn: number };
let session: Session | undefined;
let expiry: ReturnType<typeof setTimeout>;
let expires = 0;
export const editorId = () =>
  Date.now() < expires ? session?.userId : undefined;
export const draftKey = (id: string) =>
  "edit-v1:" + base + ":" + editorId() + ":" + id;
export function logout() {
  clearTimeout(expiry);
  session = undefined;
  expires = 0;
  const pages = getCurrentPages();
  if (
    pages.some(
      (page) =>
        page.route === "pages/editor/editor" ||
        page.route === "pages/inbox/inbox",
    )
  )
    wx.switchTab({ url: "/pages/index/index" });
  for (const page of pages) {
    if ("editing" in page.data) page.setData({ editing: false });
    page.selectComponent("#archive")?.setData({ editing: false });
  }
}
export function burst(count: number) {
  let last = 0,
    n = 0;
  return () => {
    const now = Date.now();
    n = now - last > 650 ? 1 : n + 1;
    last = now;
    if (n < count) return false;
    n = 0;
    return true;
  };
}
export const message = (e: unknown) =>
  wx.showToast({
    icon: "none",
    title: e instanceof Error ? e.message : "网络异常，请重试",
  });
export const confirmAction = (
  title: string,
  content: string,
  confirmText = "确认",
  cancelText = "取消",
) =>
  new Promise<boolean>((resolve) =>
    wx.showModal({
      title,
      content,
      confirmText,
      cancelText,
      success: (r) => resolve(r.confirm),
      fail: () => resolve(false),
    }),
  );

function headers() {
  if (!editorId() || !session) throw Error("请回首页连点三次校名重新登录");
  return { Authorization: "Bearer " + session.token };
}
function failure(status: number, data: unknown, token?: string) {
  if (status === 401 && token && session?.token === token) logout();
  return Error((data as { title?: string })?.title || "请求失败，请重试");
}
export function send<T>(
  path: string,
  method: "GET" | "POST" | "PUT",
  data?: object,
  auth = true,
) {
  return new Promise<T>((resolve, reject) => {
    const header = auth ? headers() : {};
    const token = session?.token;
    wx.request({
      url: base + path,
      method,
      header,
      data,
      timeout: 15000,
      success: (r) => {
        if (auth && token !== session?.token)
          return reject(Error("编辑会话已结束"));
        if (r.statusCode >= 200 && r.statusCode < 300)
          resolve((r.statusCode === 204 ? null : r.data) as T);
        else reject(failure(r.statusCode, r.data, auth ? token : undefined));
      },
      fail: reject,
    });
  });
}
export const staff = <T>(
  path: string,
  method: "GET" | "POST" | "PUT" = "GET",
  data?: object,
) => send<T>("/admin" + path, method, data);

let checking = false;
export async function identify(identifyOnly: boolean) {
  if (checking) return;
  checking = true;
  try {
    if (!base.startsWith("https://")) throw Error("微信登录需要 HTTPS");
    const code = await new Promise<string>((resolve, reject) =>
      wx.login({
        timeout: 8000,
        success: (r) => resolve(r.code),
        fail: reject,
      }),
    );
    const result = await send<Session | { openId: string } | null>(
      "/wechat/login",
      "POST",
      { code, identifyOnly },
      false,
    );
    if (!result) return;
    if ("openId" in result) return result.openId;
    session = result;
    expires = Date.now() + result.expiresIn * 1000;
    expiry = setTimeout(logout, result.expiresIn * 1000);
  } finally {
    checking = false;
  }
}
export function edit(id = "") {
  if (!editorId()) return message(Error("请回首页连点三次校名重新登录"));
  wx.navigateTo({ url: "/pages/editor/editor?id=" + encodeURIComponent(id) });
}
export function upload(filePath: string, purpose = "cat") {
  return new Promise<string>((resolve, reject) => {
    const token = session?.token;
    wx.uploadFile({
      url: base + "/admin/media",
      filePath,
      name: "file",
      formData: { purpose },
      header: headers(),
      success(r) {
        try {
          const data = JSON.parse(r.data);
          if (r.statusCode === 201 && token === session?.token)
            resolve(data.id);
          else reject(failure(r.statusCode, data, token));
        } catch {
          reject(Error("上传失败，请重试"));
        }
      },
      fail: reject,
    });
  });
}
export function thumbnail(id: string, size = "card") {
  return new Promise<string>((resolve, reject) => {
    const token = session?.token;
    wx.downloadFile({
      url:
        base +
        (size === "submission"
          ? "/admin/submissions/images/" + id
          : "/admin/media/" + id + "/" + size),
      header: headers(),
      success: (r) =>
        r.statusCode === 200 && session?.token === token
          ? resolve(r.tempFilePath)
          : reject(failure(r.statusCode, null, token)),
      fail: reject,
    });
  });
}
export let catalogRevision = 0;
export function invalidateCatalog() {
  catalogRevision++;
}
