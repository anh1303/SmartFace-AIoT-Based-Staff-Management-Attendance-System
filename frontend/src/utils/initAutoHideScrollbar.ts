export function initAutoHideScrollbar(): void {
  const scrollTimers = new WeakMap<Element, number>();

  document.addEventListener(
    'scroll',
    (event) => {
      const target = event.target instanceof Element ? event.target : document.documentElement;
      target.classList.add('sf-scrolling');

      const prevTimer = scrollTimers.get(target);
      if (prevTimer) window.clearTimeout(prevTimer);

      scrollTimers.set(
        target,
        window.setTimeout(() => {
          target.classList.remove('sf-scrolling');
          scrollTimers.delete(target);
        }, 900),
      );
    },
    { capture: true, passive: true },
  );
}
