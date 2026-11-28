import { defineConfig } from "vite";
import { fresh } from "@fresh/plugin-vite";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// WebXR needs a secure origin. VR_HTTPS=1 serves the dev server over HTTPS
// on the LAN with a throwaway self-signed cert, so a headset can open /vr.
const VR_HTTPS = Boolean(Deno.env.get("VR_HTTPS"));

export default defineConfig({
  plugins: [fresh(), tailwindcss(), ...(VR_HTTPS ? [basicSsl()] : [])],
  server: VR_HTTPS ? { host: true } : {},
});
