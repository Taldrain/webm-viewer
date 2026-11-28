// Hands out clips for the VR wall from this server: POST /wall { count }
// returns a shuffled batch of file names, and each file is served at
// /<name>.

const BATCH = 60;
// Gifs can't be played into a video texture, so they are skipped.
const VIDEO = /\.(webm|mp4)$/i;
// A folder made only of gifs would otherwise refill forever.
const MAX_EMPTY_BATCHES = 5;

export class Feed {
  readonly #publicPath: string;
  #pool: string[] = [];
  #refilling: Promise<void> | null = null;

  constructor(publicPath: string) {
    this.#publicPath = publicPath;
  }

  async next(): Promise<string> {
    let empty = 0;
    while (this.#pool.length === 0) {
      await this.#refill();
      if (this.#pool.length === 0 && ++empty >= MAX_EMPTY_BATCHES) {
        throw new Error("no webm/mp4 files to show");
      }
    }
    return this.#pool.pop()!;
  }

  url(name: string): string {
    return `${this.#publicPath}${encodeURIComponent(name)}`;
  }

  // Concurrent callers share one in-flight request.
  #refill(): Promise<void> {
    this.#refilling ??= (async () => {
      const res = await fetch(`${this.#publicPath}wall`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count: BATCH }),
      });
      if (!res.ok) {
        throw new Error(`POST /wall: ${res.status} ${res.statusText}`);
      }
      const { srcs } = (await res.json()) as { srcs: string[] };
      this.#pool.push(...srcs.filter((src) => VIDEO.test(src)));
    })().finally(() => {
      this.#refilling = null;
    });
    return this.#refilling;
  }
}
