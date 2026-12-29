import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Capacitor loads from file://-like origin; relative asset paths keep it working.
  base: "./",
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react-vendor", test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: "catalog", test: /src\/core\/(exercises|templates)\.ts$/ },
          ],
        },
      },
    },
  },
});
