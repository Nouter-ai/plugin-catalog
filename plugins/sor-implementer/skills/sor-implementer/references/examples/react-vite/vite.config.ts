import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// La configuración que sirve para un sitio del SOR. Cada opción responde a una regla del runtime:
// - base "/": los assets se piden desde la raíz; una ruta profunda no los resuelve con "./".
// - assetsInlineLimit 0: nada se inlinea como data:, así una fuente chica no queda bloqueada por la CSP.
// - sourcemap false: los .map cuentan para el tope de 5 MiB y exponen el fuente.
// - manifest false: .vite/manifest.json es un componente oculto y el bundle lo rechaza.
export default defineConfig({
  base: "/",
  plugins: [react()],
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    sourcemap: false,
    manifest: false,
  },
});
