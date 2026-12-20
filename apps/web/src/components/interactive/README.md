# Interactive islands

Interactive pieces of a post live under `src/components/interactive/<name>/`. Each island has one top-level `.tsx` entry, plus plain modules for data and math. The entry is a Solid component. Import it from an `.mdx` post or page and mount it with a client directive:

```astro
---
import NetworkWaterfall from "../../components/interactive/network-waterfall/NetworkWaterfall.tsx";
---

<NetworkWaterfall client:visible />
```

`client:visible` is the default. Astro server-renders the component into the HTML, then loads the Solid runtime and the component chunk as separate modules once the island scrolls into view. A post that never mounts an island ships neither. Use `client:idle` only when the island sits above the fold and should hydrate during browser idle time instead of waiting for a scroll.

The logging console is the same kind of island:

```astro
import LogConsole from "../../components/interactive/log-console/LogConsole.tsx";

<LogConsole client:visible />
```

Style islands with the site's Tailwind utilities and the `paper`, `ink`, `muted`, and `accent` tokens. `.dark` on `<html>` swaps those tokens, so prefer `bg-paper`, `text-ink`, and `dark:` only when a token is not enough. Use Geist (`font-sans`) for UI text and Geist Mono (`font-mono`) for numbers, URLs, and timings.

Keep an island self-contained: keyboard access, visible focus, `aria` names on controls, and `prefers-reduced-motion` for anything that animates.
