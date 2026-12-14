const taps = ["wink", "wave", "peek"] as const;
const duration = { wink: 820, wave: 980, peek: 900, nuzzle: 1280 };
type Pose = keyof typeof duration;
const timers = new WeakMap<object, ReturnType<typeof setTimeout>>();

function cancelRest(cat: object) {
  const timer = timers.get(cat);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(cat);
}

Component({
  data: {
    pose: "",
    nextTap: 0,
    webview: false,
  },
  lifetimes: {
    attached() {
      if (this.renderer === "webview") this.setData({ webview: true });
    },
    detached() {
      cancelRest(this);
    },
  },
  pageLifetimes: {
    hide() {
      this.rest();
    },
  },
  methods: {
    tap() {
      this.play(taps[this.data.nextTap]);
    },
    pet() {
      this.play("nuzzle");
    },
    play(pose: Pose) {
      if (this.data.pose === pose) return;
      cancelRest(this);
      this.setData({
        pose,
        nextTap: pose === "nuzzle" ? this.data.nextTap : (this.data.nextTap + 1) % taps.length,
      });
      timers.set(this, setTimeout(() => this.rest(), duration[pose]));
    },
    rest() {
      cancelRest(this);
      if (this.data.pose) this.setData({ pose: "" });
    },
  },
});
