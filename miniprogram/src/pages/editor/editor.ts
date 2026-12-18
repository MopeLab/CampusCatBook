import type { components } from "../../../../generated/api";
import { loadLogo } from "../../school-logo";
import { appearance, refresh, school, validId } from "../../api";
import { genders, lifeStatuses, neuterStatuses } from "../../cat-status";
import {
  editorId,
  draftKey,
  message,
  confirmAction,
  staff,
  edit,
  upload,
  thumbnail,
  invalidateCatalog,
} from "../../editor";
import { interactive, renderSchoolCard } from "../../school-cards";
type S = components["schemas"];
type Cat = S["AdminCat"];
type Link = S["CatRelationInput"];
type Form = S["Draft"] & {
  customFields: S["CatCustomField"][];
  relations: Link[];
  lifeStatus: S["CatLifeStatus"];
};
type Cards = S["SchoolCards"];
type Target = S["CatRelationTarget"];
type Run = Extract<S["SchoolCardRun"], { text: string }>;
type Tap = WechatMiniprogram.TouchEvent;
type Change = WechatMiniprogram.CustomEvent<{ value: string }>;
const marks = ["bold", "italic", "underline", "strike"] as const;
const states = { draft: "草稿", published: "已发布", unpublished: "已下架" };
const roles = {
  father: "父亲",
  mother: "母亲",
  parent: "父母",
  son: "儿子",
  daughter: "女儿",
  child: "子女",
  sibling: "同胞",
  playmate: "玩伴",
  custom: "自定义",
  brothers: "兄弟",
  sisters: "姐妹",
  "mixed-siblings": "兄妹 / 姐弟",
};
const parent = ["father", "mother", "parent"] as const;
const child = ["son", "daughter", "child"] as const;
const pairs: Link[] = [];
for (const p of parent)
  for (const c of child) {
    pairs.push(
      { targetCatId: "", type: p, reverseType: c },
      { targetCatId: "", type: c, reverseType: p },
    );
  }
for (const type of ["sibling", "playmate", "custom"] as const)
  pairs.push({ targetCatId: "", type, reverseType: type });
const filters = ["", "draft", "published", "unpublished"];
const statusOptions = Object.keys(lifeStatuses) as Form["lifeStatus"][];
const newForm = (): Form => ({
  name: "",
  campusId: null,
  coatColor: null,
  aliases: [],
  marks: "",
  bio: "",
  photoIds: [],
  lifeStatus: "healthy",
  neuterStatus: "unknown",
  adoptable: false,
  customFields: [],
  relations: [],
});
function formFor(cat: Cat): Form {
  const s = cat.draft ?? cat.published!;
  return {
    name: s.name,
    aliases: s.aliases,
    campusId: s.campusId,
    coatColor: s.coatColor,
    photoIds: s.photoIds,
    marks: s.marks,
    bio: s.bio,
    location: s.location ?? "",
    gender: s.gender ?? null,
    neuterStatus: s.neuterStatus,
    neuterDate: s.neuterDate ?? null,
    temperament: s.temperament ?? "",
    notes: s.notes ?? "",
    adoptable: !!s.adoptable,
    lifeStatus: s.lifeStatus ?? "healthy",
    statusDate: s.statusDate ?? null,
    statusNote: s.statusNote ?? "",
    customFields: s.customFields ?? [],
    relations: (cat.relations ?? [])
      .filter((r) => r.ownerCatId === cat.id && r.reverseType)
      .map(({ targetCatId, type, reverseType, label, reverseLabel }) => ({
        targetCatId,
        type: type as Link["type"],
        reverseType: reverseType!,
        label: label ?? null,
        reverseLabel: reverseLabel ?? null,
      })),
  };
}
type Local = {
  version: number;
  form: Form;
  names: Record<string, string>;
  card: S["SchoolCard"];
  logo: Cards["aboutLogo"];
  contact?: Cards["contact"];
  time: number;
};
type Op = { insert: unknown; attributes?: Record<string, unknown> };
export function toRuns(ops: Op[]) {
  const body: Run[] = [];
  for (const op of ops) {
    if (typeof op.insert !== "string") continue;
    const active = marks.filter((m) => op.attributes?.[m]);
    const last = body[body.length - 1];
    if (last && String(last.marks ?? []) === String(active))
      last.text += op.insert;
    else
      body.push(
        active.length
          ? { text: op.insert, marks: active }
          : { text: op.insert },
      );
  }
  const last = body[body.length - 1];
  if (last) last.text = last.text.replace(/\n$/, "");
  return body.filter((run) => run.text);
}
Page({
  data: {
    style: appearance().style,
    primary: "#236552",
    mode: "cat",
    title: "新建档案",
    ready: false,
    busy: false,
    error: "",
    hint: "",
    dirty: false,
    id: "",
    version: 0,
    status: "",
    states,
    published: false,
    form: newForm(),
    names: {} as Record<string, string>,
    campuses: school()?.campuses ?? [],
    coats: school()?.coatColors ?? [],
    campusNames: {} as Record<string, string>,
    coatNames: {} as Record<string, string>,
    lifeStatuses,
    statusOptions,
    genders,
    neuterStatuses,
    genderKeys: ["", "male", "female", "unknown"],
    neuterKeys: Object.keys(neuterStatuses),
    temperaments: [] as string[],
    tabs: ["资料", "照片", "关联", "补充"],
    tab: 0,
    photos: {} as Record<string, string>,
    preview: false,
    pairNames: pairs.map((p) => roles[p.type] + " ↔ " + roles[p.reverseType]),
    roles,
    incoming: [] as S["AdminCatRelation"][],
    targets: [] as Target[],
    query: "",
    filter: 0,
    filterNames: ["全部", "草稿", "已发布", "已下架"],
    rows: [] as S["AdminCatList"]["items"],
    more: false,
    campus: 0,
    pairIndexes: {} as Record<string, number>,
    sectionsEnabled: false,
    card: { title: "", body: [] } as S["SchoolCard"],
    logo: { mode: "school", id: null } as Cards["aboutLogo"],
    contact: { text: "", copyText: "", imageId: null } as Cards["contact"],
    contactSrc: "",
    logoSrc: "",
    schoolLogo: "",
    markKeys: marks,
    markLabels: ["粗体", "斜体", "下划线", "删除线"],
    formats: {} as Record<string, boolean>,
    rendered: renderSchoolCard({ title: "", body: [] }),
    conflict: false,
  },
  account: "",
  key: "",
  cards: null as Cards | null,
  rich: null as WechatMiniprogram.EditorContext | null,
  timer: 0,
  alive: true,
  searchSeq: 0,
  onLoad(o) {
    this.account = editorId() ?? "";
    if (!this.account) return;
    wx.hideShareMenu();
    const id = o.id ?? "";
    const mode = ["list", "about", "notice"].includes(id) ? id : "cat";
    if (mode === "cat" && id && !validId(id)) {
      wx.switchTab({ url: "/pages/index/index" });
      return;
    }
    this.key = draftKey(id || "new");
    this.setData({
      mode,
      id: mode === "cat" && validId(id) ? id : "",
      title:
        mode === "list"
          ? "管理档案"
          : mode === "notice"
            ? "编辑首页卡片"
            : mode === "about"
              ? "编辑关于卡片"
              : id
                ? "编辑档案"
                : "新建档案",
    });
    wx.setNavigationBarTitle({ title: this.data.title });
    void this.load();
  },
  onShow() {
    if (!this.account || editorId() !== this.account) {
      this.persist();
      wx.switchTab({ url: "/pages/index/index" });
      return;
    }
    if (this.data.ready && this.data.mode === "list") void this.list();
  },
  onHide() {
    this.persist();
  },
  onUnload() {
    this.alive = false;
    this.persist();
  },
  async load() {
    this.setData({ error: "", ready: false });
    try {
      if (!school()) await refresh();
      const config = school()!;
      wx.setNavigationBarColor({
        backgroundColor: config.theme === "warm" ? "#FFF6EA" : "#F6F7F2",
        frontColor: "#000000",
      });
      const campuses = [
        { id: "", name: this.data.mode === "list" ? "全部校区" : "暂不填写" },
        ...config.campuses,
      ];
      this.setData({
        ...appearance(),
        primary: config.primaryColor,
        campuses,
        coats: config.coatColors,
        campusNames: Object.fromEntries(campuses.map((c) => [c.id, c.name])),
        coatNames: Object.fromEntries(
          config.coatColors.map((c) => [c.code, c.label]),
        ),
      });
      const { mode, id } = this.data;
      if (mode === "list") {
        this.setData({ ready: true });
        await this.list();
        return;
      }
      if (mode === "cat") {
        void staff<string[]>("/cats/temperaments")
          .then((temperaments) => this.setData({ temperaments }))
          .catch(() => {});
        if (id) this.apply(await staff<Cat>("/cats/" + id));
      } else if (mode === "notice" || mode === "about") {
        const cards = (this.cards = await staff<Cards>("/school-cards"));
        const first = cards.sections?.[mode === "notice" ? "home" : "about"][0];
        if (first && interactive(first))
          throw Error(
            "这张卡片含图片或可复制文字，请在网页后台的「展示卡片」中编辑。",
          );
        this.setData({
          sectionsEnabled: !!cards.sections,
          card:
            first ?? (cards.sections ? { title: "", body: [] } : cards[mode]),
          version: cards.version,
          logo: cards.aboutLogo,
          contact: cards.contact ?? this.data.contact,
          schoolLogo: cards.schoolLogoId || "",
        });
      }
      const local = wx.getStorageSync(this.key) as Local;
      if (local?.time) {
        const conflict = local.version !== this.data.version;
        const use = await confirmAction(
          conflict ? "服务器已有新版" : "继续上次的编辑？",
          new Date(local.time).toLocaleString() +
            (conflict
              ? " 的本机草稿基于旧版本。可只读查看，或放弃本机改动。"
              : " 的修改仅保存在这台设备上。"),
          conflict ? "查看草稿" : "恢复",
          "放弃草稿",
        );
        if (use)
          this.setData({
            form: local.form,
            names: local.names,
            card: local.card,
            logo: local.logo,
            contact: local.contact ?? this.data.contact,
            dirty: true,
            conflict,
            hint: "已恢复本机草稿",
          });
        else if (
          await confirmAction(
            "删除本机草稿？",
            "删除后将读取服务器内容。",
            "删除",
          )
        )
          wx.removeStorageSync(this.key);
        else {
          wx.navigateBack();
          return;
        }
      }
      this.setData({
        ready: true,
        campus: Math.max(
          0,
          campuses.findIndex((c) => c.id === this.data.form.campusId),
        ),
        pairIndexes: Object.fromEntries(
          this.data.form.relations.map((r) => [
            r.targetCatId,
            pairs.findIndex(
              (p) => p.type === r.type && p.reverseType === r.reverseType,
            ),
          ]),
        ),
        preview: this.data.conflict,
        rendered: renderSchoolCard(this.data.card),
      });
      for (const photo of this.data.form.photoIds) this.photo(photo);
      this.showLogo();
      const imageId = this.data.contact.imageId;
      if (mode === "about" && imageId)
        void thumbnail(imageId, "contact").then((contactSrc) => {
          if (this.alive && imageId === this.data.contact.imageId)
            this.setData({ contactSrc });
        }, message);
    } catch (e) {
      this.setData({
        error: e instanceof Error ? e.message : "加载失败，请重试",
      });
    }
  },
  apply(cat: Cat) {
    this.key = draftKey(cat.id);
    this.setData({
      id: cat.id,
      version: cat.version,
      status:
        states[cat.status] + (cat.published && cat.draft ? " · 有草稿" : ""),
      published: !!cat.published,
      form: formFor(cat),
      names: Object.fromEntries(
        (cat.relations ?? []).map((r) => [r.targetCatId, r.name]),
      ),
      incoming: (cat.relations ?? []).filter((r) => r.ownerCatId !== cat.id),
    });
  },
  change(patch: Record<string, unknown>) {
    if (this.data.busy || this.data.conflict) return;
    this.setData({ ...patch, dirty: true, hint: "正在保存到本机…" });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.persist(), 350);
  },
  persist() {
    clearTimeout(this.timer);
    const { dirty, conflict, version, form, names, card, logo } = this.data;
    if (!dirty || conflict || !this.key) return;
    try {
      wx.setStorageSync(this.key, {
        version,
        form,
        names,
        card,
        logo,
        contact: this.data.contact,
        time: Date.now(),
      });
      if (this.alive) this.setData({ hint: "已存本机 · 尚未提交" });
      return true;
    } catch {
      if (this.alive) this.setData({ hint: "本机存储失败，请及时提交" });
      return false;
    }
  },
  async discard() {
    if (
      !(await confirmAction(
        "放弃本机修改？",
        "将删除此草稿并重新打开服务器版本。",
        "放弃",
      ))
    )
      return;
    this.setData({ dirty: false });
    wx.removeStorageSync(this.key);
    wx.redirectTo({
      url:
        "/pages/editor/editor?id=" +
        (this.data.mode === "cat" ? this.data.id : this.data.mode),
    });
  },
  async list(append = false) {
    const seq = ++this.searchSeq;
    const { rows, query, filter, campus, campuses } = this.data;
    const start = append ? rows.length : 0;
    this.setData({ busy: true, error: "" });
    try {
      const page = await staff<S["AdminCatList"]>(
        "/cats?offset=" +
          start +
          "&q=" +
          encodeURIComponent(query) +
          "&status=" +
          filters[filter] +
          (campus ? "&campusId=" + campuses[campus].id : ""),
      );
      if (seq === this.searchSeq)
        this.setData({
          rows: append ? [...rows, ...page.items] : page.items,
          more: page.hasMore,
        });
    } catch (e) {
      if (seq === this.searchSeq)
        this.setData({
          error: e instanceof Error ? e.message : "读取失败，请重试",
        });
    } finally {
      if (seq === this.searchSeq) this.setData({ busy: false });
    }
  },
  moreRows() {
    if (!this.data.busy) void this.list(true);
  },
  filterBy(e: Change) {
    this.setData({ [e.currentTarget.dataset.key]: Number(e.detail.value) });
    void this.list();
  },
  open(e: Tap) {
    edit(e.currentTarget.dataset.id);
  },
  keyword(e: Change) {
    this.setData({ query: e.detail.value });
  },
  async search() {
    if (this.data.mode === "list") return this.list();
    const seq = ++this.searchSeq;
    try {
      const targets = await staff<Target[]>(
        "/cats/" +
          (this.data.id || "00000000-0000-0000-0000-000000000000") +
          "/relation-targets?q=" +
          encodeURIComponent(this.data.query),
      );
      if (seq === this.searchSeq) {
        const options = targets.filter(
          (t) =>
            !this.data.form.relations.some((r) => r.targetCatId === t.id) &&
            !this.data.incoming.some((r) => r.targetCatId === t.id),
        );
        this.setData({ targets: options });
        if (!options.length) message(Error("没有可添加的档案"));
      }
    } catch (e) {
      message(e);
    }
  },
  tab(e: Tap) {
    this.setData({ tab: e.currentTarget.dataset.i });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  input(e: Change) {
    this.change({ [e.currentTarget.dataset.path]: e.detail.value });
  },
  option(e: Tap) {
    const { key, value } = e.currentTarget.dataset;
    const patch: Record<string, unknown> = { ["form." + key]: value || null };
    if (key === "neuterStatus" && value !== "neutered")
      patch["form.neuterDate"] = null;
    if (key === "lifeStatus") {
      if (value === "healthy") {
        patch["form.statusDate"] = null;
        patch["form.statusNote"] = "";
      }
      if (value === "adopted" || value === "deceased")
        patch["form.adoptable"] = false;
    }
    this.change(patch);
  },
  choose(e: Change) {
    const key = e.currentTarget.dataset.key;
    const i = Number(e.detail.value);
    if (key === "campusId") this.setData({ campus: i });
    this.change({
      ["form." + key]:
        key === "campusId"
          ? this.data.campuses[i].id || null
          : key === "temperament"
            ? this.data.temperaments[i]
            : e.detail.value,
    });
  },
  adopt(e: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    this.change({ "form.adoptable": e.detail.value });
  },
  addAlias() {
    this.change({ "form.aliases": [...this.data.form.aliases, ""] });
  },
  addField() {
    this.change({
      "form.customFields": [
        ...this.data.form.customFields,
        { label: "", value: "" },
      ],
    });
  },
  rearrange(e: Tap) {
    const { key, i, action } = e.currentTarget.dataset;
    const values = [
      ...this.data.form[
        key as "photoIds" | "aliases" | "customFields" | "relations"
      ],
    ];
    const [item] = values.splice(i, 1);
    if (action === "cover") values.unshift(item);
    if (action === "up") values.splice(i - 1, 0, item);
    this.change({ ["form." + key]: values });
  },
  relation(e: Change) {
    const { i, target } = e.currentTarget.dataset;
    const pair = pairs[Number(e.detail.value)];
    const links = [...this.data.form.relations];
    const targetId = target?.id ?? links[i].targetCatId;
    this.setData({
      pairIndexes: {
        ...this.data.pairIndexes,
        [targetId]: Number(e.detail.value),
      },
    });
    if (target) {
      links.push({ ...pair, targetCatId: target.id });
      this.change({
        "form.relations": links,
        names: { ...this.data.names, [target.id]: target.name },
      });
      this.setData({ targets: [], query: "" });
    } else {
      links[i] = { ...pair, targetCatId: links[i].targetCatId };
      this.change({ "form.relations": links });
    }
  },
  photo(id: string) {
    void thumbnail(id)
      .then((src) =>
        this.setData({ photos: { ...this.data.photos, [id]: src } }),
      )
      .catch(() => {});
  },
  async zoom(e: Tap) {
    try {
      wx.previewImage({
        urls: [await thumbnail(e.currentTarget.dataset.id, "detail")],
      });
    } catch (e) {
      message(e);
    }
  },
  showLogo() {
    this.setData({ logoSrc: "" });
    const { logo } = this.data;
    if (logo.mode === "school" && this.data.schoolLogo)
      void loadLogo(this.data.schoolLogo)
        .then((logoSrc) => {
          if (this.data.logo.mode === "school") this.setData({ logoSrc });
        })
        .catch(() => {});
    if (logo.mode === "custom" && logo.id)
      void thumbnail(logo.id, "logo")
        .then((logoSrc) => {
          if (logo.id === this.data.logo.id) this.setData({ logoSrc });
        })
        .catch(() => {});
  },
  logoMode(e: Tap) {
    this.change({ logo: { mode: e.currentTarget.dataset.mode, id: null } });
    this.showLogo();
  },
  removeContact() {
    this.change({ "contact.imageId": null, contactSrc: "" });
  },
  async pickContact() {
    if (this.data.busy) return;
    try {
      const { tempFiles } = await wx.chooseMedia({
        count: 1,
        mediaType: ["image"],
      });
      this.setData({ busy: true });
      const contactSrc = tempFiles[0].tempFilePath;
      const id = await upload(contactSrc, "contact");
      if (this.alive) {
        this.setData({ "contact.imageId": id, contactSrc, dirty: true });
        this.persist();
      }
    } catch (e) {
      if (!String((e as { errMsg?: string }).errMsg).includes("cancel"))
        message(e);
    } finally {
      if (this.alive) this.setData({ busy: false });
    }
  },
  async pick() {
    if (this.data.busy) return;
    const logo = this.data.mode === "about";
    try {
      const { tempFiles } = await wx.chooseMedia({
        count: logo ? 1 : Math.min(9, 12 - this.data.form.photoIds.length),
        mediaType: ["image"],
        sizeType: ["compressed"],
      });
      this.setData({ busy: true });
      let failed = 0;
      for (const file of tempFiles) {
        try {
          const path = logo
            ? await new Promise<string>((resolve, reject) =>
                wx.cropImage({
                  src: file.tempFilePath,
                  cropScale: "1:1",
                  success: (r) => resolve(r.tempFilePath),
                  fail: reject,
                }),
              )
            : file.tempFilePath;
          const id = await upload(path, logo ? "about-logo" : "cat");
          if (!this.alive) return;
          if (logo)
            this.setData({
              logo: { mode: "custom", id },
              logoSrc: path,
              dirty: true,
            });
          else
            this.setData({
              "form.photoIds": [...this.data.form.photoIds, id],
              photos: { ...this.data.photos, [id]: path },
              dirty: true,
            });
          this.persist();
        } catch (e) {
          failed++;
          if (logo) throw e;
        }
      }
      if (failed) message(Error(failed + " 张上传失败，请重新选择"));
    } catch (e) {
      if (!String((e as { errMsg?: string })?.errMsg).includes("cancel"))
        message(e);
    } finally {
      if (this.alive) this.setData({ busy: false });
    }
  },
  editorReady() {
    wx.createSelectorQuery()
      .select("#body")
      .context((r) => {
        this.rich = r.context as WechatMiniprogram.EditorContext;
        const ops: Op[] = (this.data.card.body as Run[]).map((run) => ({
          insert: run.text,
          attributes: Object.fromEntries(
            (run.marks ?? []).map((m) => [m, true]),
          ),
        }));
        ops.push({ insert: "\n" });
        this.rich.setContents({ delta: { ops } });
      })
      .exec();
  },
  body(e: WechatMiniprogram.CustomEvent<{ delta: { ops: Op[] } }>) {
    this.change({ "card.body": toRuns(e.detail.delta.ops) });
  },
  format(e: Tap) {
    this.rich?.format(e.currentTarget.dataset.mark);
  },
  formats(e: WechatMiniprogram.CustomEvent<Record<string, boolean>>) {
    this.setData({ formats: e.detail });
  },
  preview() {
    this.setData({
      preview: !this.data.preview,
      rendered: renderSchoolCard(this.data.card),
    });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  async save(e: Tap) {
    const action = e.currentTarget.dataset.action;
    if (this.data.busy || this.data.conflict || editorId() !== this.account)
      return message(Error("请重新进入编辑模式"));
    const card = this.data.mode !== "cat";
    if (action === "publish" && !card) {
      const { name, campusId, coatColor } = this.data.form;
      if (
        !name.trim() ||
        !campusId ||
        !this.data.campusNames[campusId] ||
        !coatColor
      ) {
        this.setData({ tab: 0, preview: false });
        return message(Error("发布前请填写主名、有效校区和花色"));
      }
    }
    if (
      action !== "draft" &&
      !(await confirmAction(
        action === "unpublish" ? "确认下架？" : "确认发布？",
        action === "unpublish"
          ? "公开档案将隐藏，服务器草稿保留。"
          : "保存后访客即可看到更新。",
        action === "unpublish" ? "下架" : "发布",
      ))
    )
      return;
    if (this.data.busy || !this.alive) return;
    this.persist();
    this.setData({ busy: true });
    try {
      const { form, mode, logo } = this.data;
      if (card && this.cards) {
        const { notice, about, version } = this.cards;
        const key = mode === "notice" ? "home" : "about";
        const sections = this.cards.sections;
        const value = await staff<Cards>(
          "/school-cards",
          "PUT",
          sections
            ? {
                expectedVersion: version,
                sections: {
                  ...sections,
                  [key]: [this.data.card, ...sections[key].slice(1)],
                },
                aboutLogo: logo,
              }
            : {
                expectedVersion: version,
                notice,
                about,
                [mode]: this.data.card,
                aboutLogo: logo,
                ...(mode === "about" ? { contact: this.data.contact } : {}),
              },
        );
        this.cards = value;
        this.setData({ version: value.version });
      } else {
        if (!this.data.id) {
          const created = await staff<Cat>("/cats", "POST");
          if (!this.alive) return;
          const old = this.key;
          this.key = draftKey(created.id);
          wx.setNavigationBarTitle({ title: "编辑档案" });
          this.setData({
            id: created.id,
            version: created.version,
            dirty: true,
          });
          if (this.persist()) wx.removeStorageSync(old);
        }
        const path = "/cats/" + this.data.id;
        if (action !== "unpublish") {
          const saved = await staff<Cat>(path + "/draft", "PUT", {
            expectedVersion: this.data.version,
            draft: form,
          });
          this.apply(saved);
          this.setData({ dirty: false, hint: "草稿已提交" });
          wx.removeStorageSync(this.key);
        }
        if (action !== "draft") {
          const result = await staff<Cat>(path + "/" + action, "POST", {
            expectedVersion: this.data.version,
          });
          this.apply(result);
          invalidateCatalog();
        }
      }
      this.setData({
        dirty: false,
        hint:
          action === "draft"
            ? "已存服务器草稿"
            : action === "unpublish"
              ? "已下架"
              : "已发布",
        preview: false,
      });
      wx.removeStorageSync(this.key);
      wx.showToast({ title: this.data.hint, icon: "success" });
      if (card) wx.navigateBack();
    } catch (e) {
      wx.showModal({
        title: "操作未完成",
        content:
          e instanceof Error ? e.message : "网络异常，请核对服务器内容后重试。",
        showCancel: false,
      });
    } finally {
      if (this.alive) this.setData({ busy: false });
    }
  },
});
