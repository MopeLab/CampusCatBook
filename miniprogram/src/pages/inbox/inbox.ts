import { appearance } from "../../api";
import { editorId, staff, thumbnail, message } from "../../editor";
import {
  kinds,
  diagnosticText,
  type SubmissionPage,
  type Submission,
} from "../../submissions";

function record(s: Submission) {
  const date = new Date(s.createdAt);
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    ...s,
    label: kinds[s.kind],
    info: diagnosticText(s.diagnostics),
    time:
      date.getFullYear() +
      "-" +
      two(date.getMonth() + 1) +
      "-" +
      two(date.getDate()) +
      " " +
      two(date.getHours()) +
      ":" +
      two(date.getMinutes()),
  };
}
Page({
  data: {
    style: appearance().style,
    rows: [] as ReturnType<typeof record>[],
    busy: false,
    error: "",
    next: null as number | null,
    downloading: "",
  },
  account: "",
  alive: true,
  onLoad() {
    this.account = editorId() || "";
    if (this.account) void this.load();
  },
  onShow() {
    if (!editorId() || editorId() !== this.account)
      wx.switchTab({ url: "/pages/about/about" });
  },
  onUnload() {
    this.alive = false;
  },
  refresh() {
    if (!this.data.busy) void this.load(true);
  },
  more() {
    void this.load();
  },
  async load(refresh = false) {
    if (this.data.busy) return;
    const before = refresh ? null : this.data.next;
    this.setData({ busy: true, error: "" });
    try {
      const page = await staff<SubmissionPage>(
        "/submissions" + (before ? "?before=" + before : ""),
      );
      if (this.alive && this.account === editorId()) {
        const rows = page.items.map(record);
        // Limit each bridge message to one page, even with long feedback.
        if (!before) this.setData({ rows, next: page.next });
        else {
          const offset = this.data.rows.length;
          this.setData({
            ...Object.fromEntries(
              rows.map((row, i) => ["rows[" + (offset + i) + "]", row]),
            ),
            next: page.next,
          });
        }
      }
    } catch (e) {
      if (this.alive)
        this.setData({
          error: e instanceof Error ? e.message : "网络异常，请重试",
        });
    } finally {
      if (this.alive) this.setData({ busy: false });
    }
  },
  async preview(e: WechatMiniprogram.TouchEvent) {
    if (this.data.downloading) return;
    const id = e.currentTarget.dataset.id;
    this.setData({ downloading: id });
    try {
      const path = await thumbnail(id, "submission");
      if (this.alive && this.account === editorId())
        wx.previewImage({ urls: [path] });
    } catch (e) {
      message(e);
    } finally {
      if (this.alive) this.setData({ downloading: "" });
    }
  },
});
