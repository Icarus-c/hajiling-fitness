import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Capacitor loads from file://-like origin; relative asset paths keep it working.
  base: "./",
});
