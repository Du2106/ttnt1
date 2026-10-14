export function createProgressAnimation({ schedule = requestAnimationFrame, cancel = cancelAnimationFrame, now = () => performance.now() } = {}) {
  let token = null, generation = 0;
  function stop() {
    generation++;
    if (token !== null) cancel(token);
    token = null;
  }
  return {
    stop,
    start(duration, render) {
      stop();
      const current = generation, began = now();
      if (duration <= 0) { render(1); return; }
      render(0);
      function tick(time) {
        if (current !== generation) return;
        token = null;
        const progress = Math.min(1, Math.max(0, (time - began) / duration));
        render(progress * progress * (3 - 2 * progress));
        if (progress < 1 && current === generation) token = schedule(tick);
      }
      token = schedule(tick);
    },
  };
}
