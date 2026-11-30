// The VR wall: a three.js scene that runs in a desktop or phone browser
// (drag to look) and in a WebXR headset.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Feed } from "./feed.ts";
import {
  EYE_HEIGHT,
  MAX_RADIUS,
  MIN_RADIUS,
  type Panel,
  Wall,
} from "./wall.ts";

// Thumbstick push speed, in meters per second.
const RADIUS_SPEED = 1.5;
const STICK_DEADZONE = 0.2;
// Recentering while looking within this much of level keeps the wall upright.
const LEVEL_PITCH = THREE.MathUtils.degToRad(10);
// xr-standard gamepad mapping.
const AXIS_STICK_Y = 3;
const BUTTON_A_X = 4;
const SESSION_INIT: XRSessionInit = {
  optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
};

export type SceneOptions = {
  publicPath: string;
  rows: number;
  cols: number;
  onError: (message: string) => void;
  // Called when a VR session starts or ends.
  onPresentingChange: (presenting: boolean) => void;
};

export type VrScene = {
  resize(rows: number, cols: number): void;
  // Must be called from a user gesture.
  enterVR(): Promise<void>;
  exitVR(): void;
};

// Whether this browser can run the wall in a headset, and if not, why.
export async function vrSupport(): Promise<
  "supported" | "unavailable" | "unsupported"
> {
  if (!("xr" in navigator) || !navigator.xr) {
    return "unavailable";
  }
  try {
    return (await navigator.xr.isSessionSupported("immersive-vr"))
      ? "supported"
      : "unsupported";
  } catch {
    return "unsupported";
  }
}

export function startScene(
  container: HTMLElement,
  options: SceneOptions,
): VrScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local-floor");
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#000000");

  const camera = new THREE.PerspectiveCamera(
    70,
    innerWidth / innerHeight,
    0.05,
    100,
  );
  camera.position.set(0, 1.6, 0);

  const feed = new Feed(options.publicPath);
  const wall = new Wall(feed, options.rows, options.cols, options.onError);
  scene.add(wall.object);

  // Point at a panel to hover it. Trigger toggles its sound (one panel at a
  // time; a new clip starts muted), A / X skips it. Grip recenters the wall
  // on where you look, and the thumbstick pushes the wall.
  function select(panel: Panel | null) {
    if (panel) {
      wall.toggleSound(panel);
    }
  }

  // Turn the wall to face the gaze, and tilt it when looking clearly up or
  // down (e.g. lying back). It pivots on the head, so the wall's eye-level
  // center lands straight ahead whatever the angle.
  const wallEye = new THREE.Vector3(0, EYE_HEIGHT, 0);
  function recenter() {
    const head = renderer.xr.getCamera();
    const forward = new THREE.Vector3();
    head.getWorldDirection(forward);
    const yaw = Math.atan2(-forward.x, -forward.z);
    let pitch = Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1));
    if (Math.abs(pitch) < LEVEL_PITCH) {
      pitch = 0;
    }
    wall.object.rotation.set(pitch, yaw, 0, "YXZ");
    const headPosition = new THREE.Vector3().setFromMatrixPosition(
      head.matrixWorld,
    );
    wall.object.position
      .copy(wallEye)
      .applyQuaternion(wall.object.quaternion)
      .negate()
      .add(headPosition);
  }

  const raycaster = new THREE.Raycaster();
  const tmpMatrix = new THREE.Matrix4();

  function hit(): Panel | null {
    const [first] = raycaster.intersectObjects(wall.screens, false);
    return (first?.object.userData.panel as Panel | undefined) ?? null;
  }

  function rayFrom(object: THREE.Object3D) {
    tmpMatrix.identity().extractRotation(object.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(object.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpMatrix);
  }

  // --- XR controllers (and hands: pinch is "select") -----------------------

  type Pointer = {
    controller: THREE.XRTargetRaySpace;
    ray: THREE.Line;
    source: XRInputSource | null;
    // The panel under this pointer, for A / X to skip.
    target: Panel | null;
    skipHeld: boolean;
  };

  const rayGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -1),
  ]);
  const rayMaterial = new THREE.LineBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.5,
  });

  const pointers: Pointer[] = [0, 1].map((i) => {
    const controller = renderer.xr.getController(i);
    const ray = new THREE.Line(rayGeometry, rayMaterial);
    ray.scale.z = 5;
    controller.add(ray);
    scene.add(controller);

    const pointer: Pointer = {
      controller,
      ray,
      source: null,
      target: null,
      skipHeld: false,
    };
    controller.addEventListener("connected", (e) => {
      pointer.source = e.data;
    });
    controller.addEventListener("disconnected", () => {
      pointer.source = null;
    });
    controller.addEventListener("select", () => {
      rayFrom(controller);
      select(hit());
    });
    controller.addEventListener("squeeze", recenter);
    return pointer;
  });

  function pollGamepad(pointer: Pointer, dt: number) {
    const gamepad = pointer.source?.gamepad;
    if (!gamepad) {
      return;
    }

    // Skip on the press, not while held.
    const skip = gamepad.buttons[BUTTON_A_X]?.pressed ?? false;
    if (skip && !pointer.skipHeld) {
      pointer.target?.skip();
    }
    pointer.skipHeld = skip;

    const stick = gamepad.axes[AXIS_STICK_Y] ?? 0;
    if (Math.abs(stick) > STICK_DEADZONE) {
      // Pushing forward sends the wall away.
      wall.radius = THREE.MathUtils.clamp(
        wall.radius - stick * RADIUS_SPEED * dt,
        MIN_RADIUS,
        MAX_RADIUS,
      );
    }
  }

  // --- Desktop / phone: drag to look, tap for sound, right-click to skip --

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.6, -0.01);
  controls.enableZoom = false;
  controls.enablePan = false;
  controls.rotateSpeed = -0.35;
  controls.update();

  const pointer = new THREE.Vector2();
  let downAt: { x: number; y: number } | null = null;
  let mouseHovered: Panel | null = null;

  function mouseHit(e: MouseEvent): Panel | null {
    pointer.set(
      (e.clientX / innerWidth) * 2 - 1,
      -(e.clientY / innerHeight) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    return hit();
  }

  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", (e) => {
    downAt = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener("pointerup", (e) => {
    // Ignore the end of a drag.
    if (
      !downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5
    ) {
      return;
    }
    if (e.button === 0) {
      select(mouseHit(e));
    } else if (e.button === 2) {
      mouseHit(e)?.skip();
    }
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointermove", (e) => {
    // Touch has no hover.
    if (renderer.xr.isPresenting || e.pointerType !== "mouse") {
      return;
    }
    mouseHovered = mouseHit(e);
  });
  canvas.addEventListener("pointerleave", () => {
    mouseHovered = null;
  });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  // --- Frame loop -----------------------------------------------------------

  // Pauses (zero delta) while the page is hidden.
  const timer = new THREE.Timer();
  timer.connect(document);
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();

  renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.1);

    const hovered = new Set<Panel>();
    if (renderer.xr.isPresenting) {
      for (const p of pointers) {
        // A disconnected controller keeps its last pose: it points at nothing.
        if (!p.source) {
          p.target = null;
          continue;
        }
        rayFrom(p.controller);
        const [first] = raycaster.intersectObjects(wall.screens, false);
        p.ray.scale.z = first?.distance ?? 5;
        p.target = (first?.object.userData.panel as Panel | undefined) ?? null;
        if (p.target) {
          hovered.add(p.target);
        }
        pollGamepad(p, dt);
      }
    } else {
      controls.update();
      if (mouseHovered) {
        hovered.add(mouseHovered);
      }
    }
    for (const panel of wall.panels) {
      panel.hovered = hovered.has(panel);
    }

    // The XR camera still holds last frame's pose here, which is close enough
    // to decide what is in view.
    const view = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    frustum.setFromProjectionMatrix(
      viewProjection.multiplyMatrices(
        view.projectionMatrix,
        view.matrixWorldInverse,
      ),
    );
    wall.update(dt, frustum);
    renderer.render(scene, camera);
  });

  renderer.xr.addEventListener(
    "sessionstart",
    () => options.onPresentingChange(true),
  );
  renderer.xr.addEventListener(
    "sessionend",
    () => options.onPresentingChange(false),
  );

  return {
    resize(rows, cols) {
      mouseHovered = null;
      wall.resize(rows, cols);
    },
    async enterVR() {
      const session = await navigator.xr!.requestSession(
        "immersive-vr",
        SESSION_INIT,
      );
      await renderer.xr.setSession(session);
    },
    exitVR() {
      renderer.xr.getSession()?.end();
    },
  };
}
