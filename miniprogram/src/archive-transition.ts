import { openCatDetail, reduceMotion, type CatPreview } from "./cat-route";

type Rect = WechatMiniprogram.BoundingClientRectCallbackResult;
type CoverRects = { media: Rect; frame: Rect; viewport: Rect };
type ArchiveState = {
  archive: CatPreview | null;
  flightStyle: string;
  archiveLeaving: boolean;
};
type ArchivePage = {
  data: ArchiveState;
  setData(data: Partial<ArchiveState>, callback?: () => void): void;
  selectComponent(selector: string): WechatMiniprogram.Component.TrivialInstance | null;
};
type Transition = { timer?: ReturnType<typeof setTimeout> };

const transitions = new WeakMap<ArchivePage, Transition>();

function measure(selectors: string[]): Promise<(Rect | null)[]> {
  return new Promise((resolve) => {
    const query = wx.createSelectorQuery();
    for (const selector of selectors) query.select(selector).boundingClientRect();
    query.exec(resolve);
  });
}

function frameStyle(prefix: string, rect: Rect, base: Rect) {
  // Animate the frame dimensions so aspectFit keeps the image proportional.
  return [
    `--${prefix}-x:${rect.left - base.left}px`,
    `--${prefix}-y:${rect.top - base.top}px`,
    `--${prefix}-width:${rect.width}px`,
    `--${prefix}-height:${rect.height}px`,
  ].join(";");
}

function sized(rect: Rect | null | undefined): rect is Rect {
  return !!rect && rect.width > 0 && rect.height > 0;
}

function detailComponent(page: ArchivePage) {
  return page.selectComponent("#archive") as {
    coverRects(): Promise<CoverRects | null>;
    share(): WechatMiniprogram.Page.ICustomShareContent;
  } | null;
}

export const archiveData: ArchiveState = {
  archive: null,
  flightStyle: "",
  archiveLeaving: false,
};

export const archiveMethods = {
  async openArchive(this: ArchivePage, card: CatPreview) {
    if (this.data.archive || transitions.has(this)) return;
    if (!wx.canIUse("page-container")) {
      openCatDetail(card);
      return;
    }
    const { id, name, campusId, coatColor, coverId, lifeStatus, src } = card;
    const archive = { id, name, campusId, coatColor, coverId, lifeStatus, src };
    let flightStyle = "";
    if (!reduceMotion()) {
      const transition: Transition = {};
      transitions.set(this, transition);
      const [from, to] = await measure(["#cover-" + id, "#archive-cover-target"]);
      if (transitions.get(this) !== transition) return;
      transitions.delete(this);
      if (sized(from) && sized(to)) {
        flightStyle = [
          frameStyle("cover", from, to),
          frameStyle("target", to, to),
        ].join(";");
      }
    }
    this.setData({ archive, flightStyle });
  },
  async closeArchive(this: ArchivePage) {
    const { archive, flightStyle } = this.data;
    if (!archive || transitions.has(this)) return;
    if (!flightStyle || reduceMotion()) {
      archiveMethods.dismissArchive.call(this);
      return;
    }
    const transition: Transition = {};
    transitions.set(this, transition);
    const detail = detailComponent(this);
    const [[source, list], detailRects] = await Promise.all([
      measure(["#cover-" + archive.id, "#archive-list"]),
      detail?.coverRects(),
    ]);
    if (transitions.get(this) !== transition) return;
    let exitStyle = "";
    if (sized(source) && list && detailRects) {
      const { media, frame, viewport } = detailRects;
      if (
        source.bottom > list.top && source.top < list.bottom &&
        frame.bottom > viewport.top && frame.top < viewport.bottom
      ) {
        exitStyle = [
          frameStyle("from", frame, media),
          frameStyle("cover", source, media),
        ].join(";");
      }
    }
    this.setData({ archiveLeaving: true, flightStyle: exitStyle }, () => {
      if (transitions.get(this) !== transition) return;
      transition.timer = setTimeout(
        () => archiveMethods.dismissArchive.call(this),
        (exitStyle ? 230 : 150) + 40,
      );
    });
  },
  dismissArchive(this: ArchivePage) {
    const transition = transitions.get(this);
    if (transition?.timer) clearTimeout(transition.timer);
    transitions.delete(this);
    if (this.data.archive) this.setData({ ...archiveData });
  },
  archiveMotionEnd(this: ArchivePage) {
    if (this.data.archiveLeaving) archiveMethods.dismissArchive.call(this);
  },
};

export function suspendArchive(page: ArchivePage) {
  const transition = transitions.get(page);
  if (!transition) return;
  archiveMethods.dismissArchive.call(page);
}

export function shareArchive(page: ArchivePage, path: string) {
  return detailComponent(page)?.share() ?? { path };
}
