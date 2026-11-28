import { page } from "fresh";
import { define } from "~/utils/define.ts";
import { PUBLIC_PATH } from "~/utils/env.ts";

import IslandVr from "~/islands/vr.tsx";

import { clampSize, COLS, ROWS } from "~/vr/size.ts";

export const handler = define.handlers({
  GET(ctx) {
    const params = ctx.url.searchParams;
    return page({
      rows: clampSize(params.get("rows"), ROWS),
      cols: clampSize(params.get("cols"), COLS),
    });
  },
});

export default define.page<typeof handler>(({ data }) => {
  const { rows, cols } = data;

  return <IslandVr publicPath={PUBLIC_PATH} rows={rows} cols={cols} />;
});
