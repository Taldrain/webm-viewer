import { useEffect, useRef, useState } from "preact/hooks";
import { type Bounds, COLS, ROWS } from "~/vr/size.ts";
import type { VrScene } from "~/vr/scene.ts";

type VrIslandProps = {
  publicPath: string;
  rows: number;
  cols: number;
};

type Support = "checking" | "supported" | "unavailable" | "unsupported";

const BUTTON_LABEL: Record<Support, string> = {
  checking: "…",
  supported: "ENTER VR",
  unavailable: "VR NOT AVAILABLE",
  unsupported: "VR NOT SUPPORTED",
};

const BUTTON_TITLE: Record<Support, string | undefined> = {
  checking: undefined,
  supported: undefined,
  unavailable: "WebXR needs HTTPS and a browser that supports it",
  unsupported: "No VR headset found",
};

function Stepper(
  { label, value, bounds, onChange }: {
    label: string;
    value: number;
    bounds: Bounds;
    onChange: (value: number) => void;
  },
) {
  const step = "h-8 w-8 rounded-full cursor-pointer disabled:cursor-default " +
    "disabled:opacity-30 hover:bg-white/10 focus:outline-none";
  return (
    <div className="flex items-center rounded-full bg-black/70 text-sm text-white ring-1 ring-white/20">
      <button
        type="button"
        className={step}
        aria-label={`fewer ${label}`}
        disabled={value <= bounds.min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <span className="w-16 text-center tabular-nums">
        {value} {label}
      </span>
      <button
        type="button"
        className={step}
        aria-label={`more ${label}`}
        disabled={value >= bounds.max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}

export default function VrIsland(
  { publicPath, rows: initRows, cols: initCols }: VrIslandProps,
) {
  const container = useRef<HTMLDivElement>(null);
  const scene = useRef<VrScene | null>(null);
  const [rows, setRows] = useState(initRows);
  const [cols, setCols] = useState(initCols);
  const [support, setSupport] = useState<Support>("checking");
  const [presenting, setPresenting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // three.js is only loaded in the browser.
    import("~/vr/scene.ts").then(async ({ startScene, vrSupport }) => {
      scene.current = startScene(container.current!, {
        publicPath,
        rows,
        cols,
        onError: setError,
        onPresentingChange: setPresenting,
      });
      setSupport(await vrSupport());
    }).catch((err) => setError(String(err)));
  }, []);

  // Keep the size in the URL so a reload or bookmark gets the same wall.
  const resize = (nextRows: number, nextCols: number) => {
    setRows(nextRows);
    setCols(nextCols);
    scene.current?.resize(nextRows, nextCols);
    const url = new URL(location.href);
    url.searchParams.set("rows", String(nextRows));
    url.searchParams.set("cols", String(nextCols));
    history.replaceState(null, "", url);
  };

  const toggleVR = () => {
    if (presenting) {
      scene.current?.exitVR();
    } else {
      scene.current?.enterVR().catch((err) => setError(String(err)));
    }
  };

  return (
    <>
      <div ref={container} className="fixed inset-0 bg-black select-none" />
      {error && (
        <p className="fixed left-3 top-3 m-0 text-sm text-[#FF6A3D]">
          {error}
        </p>
      )}
      <div className="fixed right-4 bottom-4 flex flex-wrap items-center justify-end gap-2 opacity-40 transition-opacity hover:opacity-100 focus-within:opacity-100">
        <Stepper
          label="rows"
          value={rows}
          bounds={ROWS}
          onChange={(value) => resize(value, cols)}
        />
        <Stepper
          label="cols"
          value={cols}
          bounds={COLS}
          onChange={(value) => resize(rows, value)}
        />
        <button
          type="button"
          onClick={toggleVR}
          disabled={support !== "supported"}
          title={BUTTON_TITLE[support]}
          className="h-8 rounded-full bg-[#FF6A3D] px-4 text-sm font-semibold tracking-wide text-white shadow-sm cursor-pointer focus:outline-none disabled:cursor-default disabled:bg-neutral-700 disabled:text-neutral-300"
        >
          {presenting ? "EXIT VR" : BUTTON_LABEL[support]}
        </button>
      </div>
    </>
  );
}
