import * as THREE from "three";
import type { Feed } from "./feed.ts";

// Distances are in meters, from the local-floor origin (the user's feet
// when the session started).
const PANEL_HEIGHT = 0.85;
const GAP = 0.08;
export const EYE_HEIGHT = 1.5;
// At most this many rows sit above the eye-level row: extra rows are added
// below, even under the floor, so the top stays within easy view.
const MAX_ROWS_ABOVE = 2;
// Rows above and below eye height tilt towards you, by at most this much.
const MAX_TILT = THREE.MathUtils.degToRad(15);
export const MIN_RADIUS = 1.5;
export const MAX_RADIUS = 8;
// How fast panels glide to their new place, per second.
const EASE = 5;
// Videos have no controls, keep unmuted playback quiet.
const VOLUME = 0.3;
// A panel counts as in view while a sphere this many times its width
// touches the view frustum, so videos start playing just before they show.
const VIEW_MARGIN = 1;
// Rows may fill this much of the full circle before the wall is pushed back
// to make room.
const MAX_FILL = 0.95;

// The outline drawn behind a hovered or audible panel, in meters.
const BORDER = 0.012;
const HOVER_COLOR = new THREE.Color("#ffffff");
const AUDIBLE_COLOR = new THREE.Color("#ff6a3d");

// One video on the wall. Its width follows the video's aspect ratio, so a
// row reflows whenever one of its panels changes clip.
export class Panel {
  readonly object = new THREE.Group();
  readonly screen: THREE.Mesh;
  readonly #border: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly #video = document.createElement("video");
  readonly #texture: THREE.VideoTexture;
  readonly #feed: Feed;
  readonly #onError: (message: string) => void;

  aspect = 16 / 9;
  hovered = false;
  audible = false;

  // Current and target placement on the cylinder, eased every frame.
  angle = 0;
  width = PANEL_HEIGHT * this.aspect;
  targetAngle = 0;
  #placed = false;
  // Whether the video should be playing: in view, or audible.
  #active = false;
  #disposed = false;

  constructor(
    feed: Feed,
    geometry: THREE.PlaneGeometry,
    onError: (message: string) => void,
  ) {
    this.#feed = feed;
    this.#onError = onError;

    const video = this.#video;
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.volume = VOLUME;
    video.addEventListener("loadedmetadata", () => {
      if (video.videoWidth && video.videoHeight) {
        this.aspect = video.videoWidth / video.videoHeight;
      }
    });
    video.addEventListener("ended", () => this.skip());
    // A clip the headset can't decode is just skipped.
    video.addEventListener("error", () => this.skip());

    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.#texture = texture;

    this.screen = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
    );
    this.screen.userData.panel = this;

    this.#border = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }),
    );
    this.#border.position.z = -0.002;
    this.#border.visible = false;

    this.object.add(this.#border, this.screen);
  }

  // A new clip always starts muted, even if the previous one was audible.
  async skip() {
    this.#setAudible(false);
    try {
      const name = await this.#feed.next();
      // The panel may have been removed from the wall while fetching.
      if (this.#disposed) {
        return;
      }
      this.#video.src = this.#feed.url(name);
      if (this.#active) {
        this.#play();
      }
    } catch (err) {
      console.error(err);
      this.#onError(String(err));
    }
  }

  // Use Wall.toggleSound, which keeps a single panel audible.
  setSound(audible: boolean) {
    this.#setAudible(audible);
    if (audible) {
      this.#play();
    }
  }

  dispose() {
    this.#disposed = true;
    this.#video.pause();
    this.#video.removeAttribute("src");
    this.#video.load();
    this.#texture.dispose();
    (this.screen.material as THREE.Material).dispose();
    this.#border.material.dispose();
  }

  #setAudible(audible: boolean) {
    this.audible = audible;
    this.#video.muted = !audible;
  }

  // Pause what can't be seen so the headset only decodes visible videos.
  // An audible panel keeps playing so its sound carries on.
  setInView(inView: boolean) {
    const active = inView || this.audible;
    if (active === this.#active) {
      return;
    }
    this.#active = active;
    if (active) {
      this.#play();
    } else {
      this.#video.pause();
    }
  }

  // A sphere around the panel, to test it against the view frustum.
  bounds(sphere: THREE.Sphere): THREE.Sphere {
    this.screen.getWorldPosition(sphere.center);
    sphere.radius = this.width * VIEW_MARGIN;
    return sphere;
  }

  // Unmuted playback can be refused (no user gesture yet): fall back to
  // muted so the video keeps playing.
  #play() {
    this.#active = true;
    this.#video.play().catch(() => {
      this.#setAudible(false);
      this.#video.play().catch(() => {});
    });
  }

  update(dt: number, distance: number, y: number, pitch: number) {
    const targetWidth = PANEL_HEIGHT * this.aspect;
    const t = this.#placed ? Math.min(1, dt * EASE) : 1;
    this.#placed = true;
    this.angle += (this.targetAngle - this.angle) * t;
    this.width += (targetWidth - this.width) * t;

    // Flat panels facing the center: rotating +z by -angle gives
    // (-sin, 0, cos), pointing back at the origin. Then tilt by `pitch`
    // (positive faces down).
    this.object.position.set(
      distance * Math.sin(this.angle),
      y,
      -distance * Math.cos(this.angle),
    );
    this.object.rotation.order = "YXZ";
    this.object.rotation.y = -this.angle;
    this.object.rotation.x = pitch;
    this.screen.scale.set(this.width, PANEL_HEIGHT, 1);

    this.#border.visible = this.hovered || this.audible;
    if (this.#border.visible) {
      this.#border.scale.set(
        this.width + 2 * BORDER,
        PANEL_HEIGHT + 2 * BORDER,
        1,
      );
      this.#border.material.color.copy(
        this.audible ? AUDIBLE_COLOR : HOVER_COLOR,
      );
    }
  }
}

// Rows of panels laid out on a cylinder around the user, centered on where
// they faced when the scene started (or last recentered, which can also tilt
// the whole wall up or down).
export class Wall {
  readonly object = new THREE.Group();
  rows: Panel[][] = [];
  radius = 3.5;
  readonly #feed: Feed;
  readonly #geometry = new THREE.PlaneGeometry(1, 1);
  readonly #onError: (message: string) => void;

  constructor(
    feed: Feed,
    rows: number,
    cols: number,
    onError: (message: string) => void,
  ) {
    this.#feed = feed;
    this.#onError = onError;
    this.resize(rows, cols);
  }

  // Panels that stay keep their clip and glide to their new slot. New
  // panels get a clip of their own, removed ones are torn down.
  resize(rows: number, cols: number) {
    const next = Array.from(
      { length: rows },
      (_, r) =>
        Array.from({ length: cols }, (_, c) => {
          const kept = this.rows[r]?.[c];
          if (kept) {
            return kept;
          }
          const panel = new Panel(this.#feed, this.#geometry, this.#onError);
          this.object.add(panel.object);
          panel.skip();
          return panel;
        }),
    );
    const keep = new Set(next.flat());
    for (const panel of this.panels) {
      if (!keep.has(panel)) {
        this.object.remove(panel.object);
        panel.dispose();
      }
    }
    this.rows = next;
  }

  // Only one panel plays sound at a time.
  toggleSound(panel: Panel) {
    const audible = !panel.audible;
    if (audible) {
      for (const other of this.panels) {
        if (other !== panel && other.audible) {
          other.setSound(false);
        }
      }
    }
    panel.setSound(audible);
  }

  get panels(): Panel[] {
    return this.rows.flat();
  }

  get screens(): THREE.Object3D[] {
    return this.panels.map((panel) => panel.screen);
  }

  update(dt: number, frustum: THREE.Frustum) {
    // Lay rows out by arc length from their widths at final size, so panels
    // glide straight to their slot.
    const layouts = this.rows.map((row) => {
      const widths = row.map((panel) => PANEL_HEIGHT * panel.aspect);
      const total = widths.reduce((sum, w) => sum + w, 0) +
        GAP * (row.length - 1);
      return { widths, total };
    });

    // A long row would wrap around and overlap itself: keep the wall far
    // enough that the longest one fits in the circle.
    const longest = Math.max(...layouts.map((layout) => layout.total));
    this.radius = Math.min(
      MAX_RADIUS,
      Math.max(this.radius, MIN_RADIUS, longest / (2 * Math.PI * MAX_FILL)),
    );

    // Rows stack around eye height, first row on top.
    const above = Math.min(
      MAX_ROWS_ABOVE,
      Math.ceil((this.rows.length - 1) / 2),
    );

    this.rows.forEach((row, r) => {
      const y = EYE_HEIGHT + (above - r) * (PANEL_HEIGHT + GAP);
      const pitch = THREE.MathUtils.clamp(
        Math.atan2(y - EYE_HEIGHT, this.radius),
        -MAX_TILT,
        MAX_TILT,
      );
      const { widths, total } = layouts[r];
      let arc = -total / 2;
      row.forEach((panel, i) => {
        panel.targetAngle = (arc + widths[i] / 2) / this.radius;
        arc += widths[i] + GAP;
        panel.update(dt, this.radius, y, pitch);
        panel.setInView(frustum.intersectsSphere(panel.bounds(sphere)));
      });
    });
  }
}

const sphere = new THREE.Sphere();
