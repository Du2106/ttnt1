export function createPlayback({
  onFrame,
  onState,
  delay = () => 450,
  schedule = setTimeout,
  cancel = clearTimeout,
}) {
  let frames = [],
    index = -1,
    timer = null,
    playing = false;
  const state = () => ({ index, total: frames.length, playing });
  function pause() {
    if (timer !== null) cancel(timer);
    timer = null;
    playing = false;
    onState(state());
  }
  function seek(next) {
    if (!frames.length) return;
    index = Math.max(0, Math.min(next, frames.length - 1));
    onFrame(frames[index], state());
    onState(state());
  }
  function tick() {
    timer = null;
    if (!playing) return;
    seek(index + 1);
    if (index === frames.length - 1) pause();
    else timer = schedule(tick, delay());
  }
  return {
    load(next) {
      pause();
      frames = next;
      index = -1;
      onState(state());
    },
    play() {
      if (!frames.length || playing) return;
      if (index === frames.length - 1) index = -1;
      playing = true;
      tick();
    },
    pause,
    next() {
      pause();
      seek(index + 1);
    },
    seek(next) {
      pause();
      seek(next);
    },
    restart() {
      pause();
      if (frames.length) seek(0);
    },
    clear() {
      pause();
      frames = [];
      index = -1;
      onState(state());
    },
  };
}
