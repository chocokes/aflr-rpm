import { lazy, type ComponentType } from 'react';

type Module = { default: ComponentType };

/**
 * React.lazy for a page whose code can be fetched ahead of time. Once that has finished the page
 * renders at once: plain React.lazy would still show the "Loading…" fallback for a moment.
 */
export function lazyPage(load: () => Promise<Module>) {
  let loaded: Module | undefined;
  let request: Promise<Module> | undefined;
  const preload = () => (request ??= load().then((m) => (loaded = m)));
  // React asks for a thenable: one that answers immediately lets it render without suspending.
  const ready = (m: Module) => ({ then: (done: (m: Module) => void) => done(m) }) as unknown as Promise<Module>;
  return { Page: lazy(() => (loaded ? ready(loaded) : preload())), preload };
}
