import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The catalogue of the components: `pnpm exec vite test/catalogue --port 3240`.
export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", strictPort: true },
});
