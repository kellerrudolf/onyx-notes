import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

/* GitHub Pages sert le dossier docs/ de la branche main, à l'adresse /onyx-notes/. */
export default defineConfig({
  base: "./",
  build: { outDir: "docs" },
  plugins: [react(), viteSingleFile()],
});
