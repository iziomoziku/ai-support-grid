import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development, Vite serves the UI with hot reload and forwards API calls to
// the Express API. In production, Express serves the built files from dist/.
const api = process.env.API_URL ?? "http://localhost:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/tickets": api,
      "/health": api,
    },
  },
});
