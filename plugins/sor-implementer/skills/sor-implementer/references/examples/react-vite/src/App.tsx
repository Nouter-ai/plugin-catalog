import { useEffect, useState } from "react";

/** Lo que el runtime sirve en `/config.json`: el sitio, su ambiente y los flags públicos. */
interface Config {
  site?: { title?: string };
}

/**
 * El título sale de `/config.json`, del mismo origen: es el `fetch` que `connect-src 'self'` permite. El `style={{ … }}`
 * de abajo es CSSOM y la CSP lo deja pasar; un `<style>` o un atributo `style=""` en el HTML no.
 */
export default function App() {
  const [title, setTitle] = useState("Mi sitio");

  useEffect(() => {
    fetch("/config.json", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Config>) : null))
      .then((config) => {
        const next = config?.site?.title;
        if (typeof next === "string") setTitle(next);
      })
      .catch(() => undefined);
  }, []);

  return (
    <main style={{ padding: "2rem", minHeight: "100vh" }}>
      <h1>{title}</h1>
      <p>
        El título sale de <code>/config.json</code>, servido por el runtime.
      </p>
    </main>
  );
}
