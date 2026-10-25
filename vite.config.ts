import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    manifest: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "physics",
              test: /node_modules[/\\]@dimforge[/\\]rapier3d-compat/,
            },
            {
              name: "three",
              test: /node_modules[/\\]three[/\\]/,
            },
          ],
        },
      },
    },
  },
});
