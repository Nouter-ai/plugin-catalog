# Ejemplo: un sitio React con Vite

Un front mínimo —React, Vite y un `fetch` a `/config.json`— armado para publicarse en un sitio del SOR. Es el ejemplo que
acompaña a [la guía del sitio](../../sites.md); el camino completo es `npm run build`, `nouter-sor site build` y
`nouter-sor site publish`.

## Qué hay acá

- `vite.config.ts`: la configuración que sirve para el runtime (`base: "/"`, `assetsInlineLimit: 0`, `sourcemap: false`,
  `manifest: false`, `outDir: "dist"`).
- `index.html` y `src/`: el fuente. Un solo `<script type="module" src="/src/main.tsx">`, sin inline; el CSS va en un archivo
  y una imagen chica queda como archivo real (no como `data:`).
- `dist/`: el build ya hecho, versionado.

## Cómo se regenera el `dist/`

```sh
npm ci
npm run build      # deja dist/index.html y dist/assets/*
```

Después se commitea el `dist/` nuevo junto con el cambio del fuente. Los hashes del nombre (`index-<hash>.js`) cambian en
cada build: no importa cuáles sean, importa que el `index.html` los referencie y que los archivos existan.

## Por qué el `dist/` está versionado

El test de la guía (`cli/src/site-build-guide.test.ts`) lee este `dist/` **sin red y sin Vite**: corre las reglas reales del
bundle (`buildBundle` y `readBundleArtifact`) sobre él. Si el ejemplo se separa del contrato —un `.vite/manifest.json`, un
`<style>`, un asset que falta—, cae el test y no un sitio real. Por eso el build se versiona en vez de generarse en la
suite.

## Si el sitio publicado no se ve

- **La página carga pero la aplicación no monta.** Mirá la consola: si un script llega como `text/html`, el `base` no es
  `/` o el `entry` no es `index.html`. El runtime devuelve un `dist/` incompleto con `index.html` y `200`, y el navegador
  marca un error de MIME (`nosniff`).
- **Una ruta profunda (un deep link) vuelve vacía.** La vuelta de la SPA del runtime es `/index.html`, no el `--entry` que
  hayas pasado; si el sitio es una SPA, usá `--entry index.html`.
- **El publish falla por tamaño.** El bundle tiene 4 MiB por archivo y 5 MiB en total: el build es para la UI, no para
  media pesada.
- **Publicado no es servido.** Una versión publicada todavía puede esperar la aprobación (en producción) o el despliegue
  del runtime: hasta entonces la URL no la sirve.
