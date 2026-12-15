import { editorId, edit } from "../../editor";
import {
  appearance,
  cardLabels,
  image,
  imageLink,
  lanCover,
  lanCovers,
  navigationMetrics,
  photoCoverId,
  placeholderCover,
  refresh,
  request,
  school,
  validDetail,
  validId,
  type Detail,
} from "../../api";
import { openRelatedCat, type CatPreview } from "../../cat-route";
import { genders, lifeStatuses, neuterStatuses } from "../../cat-status";

type Photo = {
  id: string;
  src: string;
  requested: boolean;
  loaded: boolean;
  failed: boolean;
};

type DetailLoad = { abort?: () => void };
const activeLoads = new WeakMap<object, DetailLoad>();
const edgeTouches = new WeakMap<object, WechatMiniprogram.TouchDetail>();
const backEdgeWidth = 24;
const backSwipeDistance = 60;
type Link = NonNullable<Detail["relations"]>[number];
type Related = Link & { label: string; src: string; fallback: string; retried?: true };
const relationLabels: Record<Link["type"], string> = {
  father: "父亲", mother: "母亲", parent: "父母", son: "儿子", daughter: "女儿",
  child: "子女", sibling: "兄弟姐妹", playmate: "玩伴", custom: "关联猫咪",
  brothers: "兄弟", sisters: "姐妹",
  "mixed-siblings": "兄妹／姐弟",
};

function relatedCovers(links: Detail["relations"]): Related[] {
  if (!Array.isArray(links)) return [];
  return links.flatMap((link) => {
    if (!link || typeof link.name !== "string" || !validId(link.targetCatId) ||
        !Object.prototype.hasOwnProperty.call(relationLabels, link.type)) return [];
    const fallback = placeholderCover(link.coatColor ?? "unknown");
    const coverId = photoCoverId(link.coverId ?? null);
    const src = coverId && validId(coverId) ? link.coverUrl || image(coverId, "card") : fallback;
    const label = link.type === "custom" && typeof link.label === "string" ? link.label.trim() : "";
    return [{ ...link, label: label || relationLabels[link.type], src, fallback }];
  });
}

Component({
  options: { styleIsolation: "apply-shared" },
  properties: {
    catId: String,
    preview: { type: null, value: null as CatPreview | null },
    initialDetail: { type: null, value: null as Detail | null },
    backToList: Boolean,
    edgeBack: Boolean,
    flightStyle: String,
    leaving: Boolean,
  },
  data: {
    editing: false,
    webview: false,
    cat: null as Detail | null,
    aliases: "",
    relations: [] as Related[],
    campus: "",
    coat: "",
    lifeStatusLabel: "",
    showAdoptable: false,
    lifeStatusIcon: "",
    neuterStatusLabel: "",
    genderLabel: "",
    statusDateLabel: "",
    statusNoteLabel: "",
    thumbnail: "",
    photos: [] as Photo[],
    cover: "",
    slide: 0,
    ...appearance(),
    navTop: 24,
    navHeight: 44,
    configPending: !school(),
    revealDetail: false,
    configError: false,
    state: "loading",
    errorMessage: "",
  },
  lifetimes: {
    attached() {
      this.setData({editing: !!editorId()});
      const { preview, initialDetail, catId } = this.data;
      this.setData({
        ...navigationMetrics(),
        webview: this.renderer === "webview",
        thumbnail: preview?.src || "",
      });
      if (validDetail(initialDetail) && initialDetail.id === catId) {
        activeLoads.set(this, {});
        this.showDetail(initialDetail, false);
        this.config();
      } else {
        this.labels();
        this.load();
      }
    },
    detached() {
      this.cancelLoad();
    },
  },
  observers: {
    leaving(leaving: boolean) {
      if (leaving) this.cancelLoad();
    },
  },
  pageLifetimes: {
    show() {
      this.setData({editing: !!editorId()});
      if (!this.data.leaving && !activeLoads.has(this)) this.load();
    },
    hide() {
      this.cancelEdgeTouch();
      this.cancelLoad();
    },
  },
  methods: {
    editCat() { edit(this.data.catId); },
    edgeTouchStart(e: WechatMiniprogram.TouchEvent) {
      this.cancelEdgeTouch();
      const [touch] = e.touches;
      if (
        this.data.edgeBack && !this.data.leaving && e.touches.length === 1 &&
        touch.clientX >= 0 && touch.clientX <= backEdgeWidth
      ) edgeTouches.set(this, touch);
    },
    edgeTouchMove(e: WechatMiniprogram.TouchEvent) {
      const start = edgeTouches.get(this);
      if (!start) return;
      const [touch] = e.touches;
      if (e.touches.length !== 1 || touch.identifier !== start.identifier) {
        this.cancelEdgeTouch();
        return;
      }
      const dx = touch.clientX - start.clientX;
      const dy = Math.abs(touch.clientY - start.clientY);
      if (dx < -12 || (dy > 12 && dy > dx)) this.cancelEdgeTouch();
    },
    edgeTouchEnd(e: WechatMiniprogram.TouchEvent) {
      const start = edgeTouches.get(this);
      this.cancelEdgeTouch();
      if (!start || this.data.leaving || e.touches.length) return;
      const end = e.changedTouches.find((touch) => touch.identifier === start.identifier);
      if (!end) return;
      const dx = end.clientX - start.clientX;
      const dy = Math.abs(end.clientY - start.clientY);
      if (dx >= backSwipeDistance && dx >= dy * 1.4) this.home();
    },
    cancelEdgeTouch() {
      edgeTouches.delete(this);
    },
    coverRects() {
      if (this.data.slide !== 0) return Promise.resolve(null);
      return new Promise<{
        media: WechatMiniprogram.BoundingClientRectCallbackResult;
        frame: WechatMiniprogram.BoundingClientRectCallbackResult;
        viewport: WechatMiniprogram.BoundingClientRectCallbackResult;
      } | null>((resolve) => {
        const query = this.createSelectorQuery();
        query.select(".detail-media").boundingClientRect();
        query.select(".detail-media-frame").boundingClientRect();
        query.select(".page-scroll").boundingClientRect();
        query.exec(([media, frame, viewport]) =>
          resolve(media?.width && media.height && frame && viewport
            ? { media, frame, viewport }
            : null),
        );
      });
    },
    coverMotionEnd(e: WechatMiniprogram.CustomEvent<{ animationName?: string }>) {
      if (this.data.leaving && e.detail?.animationName === "detail-cover-out")
        this.triggerEvent("motionend");
    },
    cancelLoad() {
      const load = activeLoads.get(this);
      activeLoads.delete(this);
      load?.abort?.();
    },
    labels() {
      const cat = this.data.cat || this.data.preview;
      const status = cat ? lifeStatuses[cat.lifeStatus] : undefined;
      const labels = cat ? cardLabels(cat) : null;
      const preview = this.data.preview;
      if (labels && !labels.coat && preview?.coat && preview.coatColor === cat?.coatColor)
        labels.coat = preview.coat;
      this.setData({
        ...appearance(),
        ...labels,
        configPending: !school() && !this.data.configError,
        lifeStatusLabel: status?.label || "",
        lifeStatusIcon: status?.icon || "",
        statusDateLabel: status?.date || "",
        statusNoteLabel: status?.note || "",
      });
    },
    config() {
      const current = activeLoads.get(this);
      this.setData({ configError: false, configPending: !school() });
      void refresh().then(
        () => {
          if (activeLoads.get(this) === current) this.labels();
        },
        () => {
          if (activeLoads.get(this) === current)
            this.setData({ configError: true, configPending: false });
        },
      );
    },
    load() {
      this.cancelLoad();
      const { catId } = this.data;
      if (!validId(catId)) {
        this.hideArchive();
        return;
      }
      if (this.data.state === "error")
        this.setData({ state: this.data.cat ? "ready" : "loading" });
      const current: DetailLoad = {};
      activeLoads.set(this, current);
      this.config();
      const { response, abort } = request<Detail>("/cats/" + catId);
      current.abort = abort;
      void response
        .then((r) => {
          if (activeLoads.get(this) !== current) return;
          if (r.status === 404) {
            this.hideArchive();
            return;
          }
          if (r.status === 429 || r.status === 503) {
            this.setData({
              state: "error",
              errorMessage: "服务繁忙，请稍后重试",
            });
            return;
          }
          const cat = r.data;
          if (r.status !== 200 || !validDetail(cat) || cat.id !== catId) throw Error();
          this.showDetail(cat);
        })
        .catch(() => {
          if (activeLoads.get(this) === current)
            this.setData({ state: "error", errorMessage: "暂时无法读取档案" });
        })
        .finally(() => {
          current.abort = undefined;
        });
    },
    showDetail(cat: Detail, reveal = true) {
      const coverId = photoCoverId(cat.coverId);
      const hasPhotos = coverId !== null;
      const slide = hasPhotos ? Math.min(this.data.slide, cat.photoIds.length - 1) : 0;
      const photos = hasPhotos
        ? cat.photoIds.map((id, i) => {
            const src = cat.photoUrls?.[i] || image(id);
            const previous = this.data.photos.find(
              (p) => p.id === id && p.src === src,
            );
            return {
              id,
              src,
              requested: i === slide || previous?.requested === true,
              loaded: previous?.loaded === true,
              failed: previous?.failed === true,
            };
          })
        : [];
      const { preview, thumbnail } = this.data;
      const sameCover = preview && photoCoverId(preview.coverId) === coverId &&
        (hasPhotos || preview.coatColor === cat.coatColor);
      this.setData({
        cat,
        revealDetail: reveal && !this.data.cat,
        slide,
        photos,
        aliases: cat.aliases.join("、"),
        relations: relatedCovers(cat.relations),
        neuterStatusLabel: neuterStatuses[cat.neuterStatus] ?? neuterStatuses.unknown,
        genderLabel: cat.gender ? genders[cat.gender] ?? "" : "",
        thumbnail: sameCover ? thumbnail : "",
        cover: hasPhotos ? "" : placeholderCover(cat.coatColor),
        state: "ready",
      });
      this.labels();
    },
    hideArchive() {
      this.setData({
        state: "hidden",
        cat: null,
        preview: null,
        aliases: "",
        relations: [],
        thumbnail: "",
        cover: "",
        photos: [],
        campus: "",
        coat: "",
        lifeStatusLabel: "",
        lifeStatusIcon: "",
        genderLabel: "",
      });
    },
    thumbnailFailed() {
      this.setData({ thumbnail: "" });
    },
    changePhoto(e: WechatMiniprogram.CustomEvent<{ current: number }>) {
      const slide = e.detail.current;
      if (this.data.photos[slide] && slide !== this.data.slide)
        this.setData({ slide, ["photos[" + slide + "].requested"]: true });
    },
    loaded(e: WechatMiniprogram.CustomEvent) {
      const { i, src } = e.currentTarget.dataset;
      if (this.data.photos[i]?.src === src)
        this.setData({ ["photos[" + i + "].loaded"]: true });
    },
    failed(e: WechatMiniprogram.CustomEvent) {
      const { i, src } = e.currentTarget.dataset;
      if (this.data.photos[i]?.src === src)
        this.setData({ ["photos[" + i + "].failed"]: true });
    },
    async retryImage(e: WechatMiniprogram.TouchEvent) {
      const i = e.currentTarget.dataset.i;
      const cat = this.data.cat;
      const photo = this.data.photos[i];
      if (!cat || !photo) return;
      const current = activeLoads.get(this);
      try {
        const src = cat.photoUrls
          ? await imageLink(photo.id)
          : image(photo.id) + "?v=" + Date.now();
        if (activeLoads.get(this) !== current || this.data.photos[i]?.src !== photo.src)
          return;
        this.setData({
          ["photos[" + i + "]"]: { ...photo, src, loaded: false, failed: false },
        });
      } catch {
        if (activeLoads.get(this) === current)
          wx.showToast({ title: "暂时无法加载照片", icon: "none" });
      }
    },
    zoom(e: WechatMiniprogram.TouchEvent) {
      const urls = this.data.photos.map((p) => p.src);
      wx.previewImage({ urls, current: urls[e.currentTarget.dataset.i] });
    },
    share() {
      const { cat, name } = this.data;
      const coverId = cat ? photoCoverId(cat.coverId) : null;
      return cat
        ? {
            title: name + " · " + cat.name,
            path: "/pages/cat/detail?id=" + cat.id,
            imageUrl: coverId ? image(coverId, "share") : placeholderCover(cat.coatColor),
          }
        : { title: name, path: "/pages/index/index" };
    },
    home() {
      this.triggerEvent("close");
    },
    related(e: WechatMiniprogram.TouchEvent) {
      const { id } = e.currentTarget.dataset;
      if (!this.data.leaving && id !== this.data.catId &&
          this.data.relations.some((link) => link.targetCatId === id)) {
        openRelatedCat(id, () => wx.showToast({ title: "暂时无法打开档案", icon: "none" }));
      }
    },
    async relatedCoverError(e: WechatMiniprogram.CustomEvent) {
      const { i, src } = e.currentTarget.dataset;
      const link = this.data.relations[i];
      if (!link || link.src !== src || src === link.fallback) return;
      const path = "relations[" + i + "]";
      const current = activeLoads.get(this);
      this.setData({ [path]: { ...link, src: link.fallback, retried: true } });
      if (!current || !link.coverId || link.retried || (!link.coverUrl && !lanCovers)) return;
      try {
        const url = link.coverUrl ? await imageLink(link.coverId, "card") : await lanCover(link.coverId);
        const row = this.data.relations[i];
        if (activeLoads.get(this) === current && row?.targetCatId === link.targetCatId &&
            row.src === link.fallback) this.setData({ [path + ".src"]: url });
      } catch {
        // Keep the local coat placeholder if the thumbnail is unavailable.
      }
    },
  },
});
