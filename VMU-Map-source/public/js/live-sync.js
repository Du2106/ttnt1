export function createLiveSync({ load, subscribe, revision = null, onData, onState, schedule = setTimeout, cancel = clearTimeout, interval = 30000 }) {
  let stopped = false, pending = null, again = false, timer = null, connected = false;
  async function refresh() {
    if (stopped) return;
    if (pending) { again = true; return pending; }
    pending = (async () => {
      do {
        again = false;
        try {
          const snapshot = await load(revision);
          if (stopped) return;
          if (snapshot && snapshot.revision !== revision) {
            const applied = await onData(snapshot);
            if (stopped) return;
            if (applied === false) { onState("pending"); continue; }
            revision = snapshot.revision;
          }
          onState(connected ? "live" : "fallback");
        } catch (error) {
          if (!stopped) onState("error", error);
        }
      } while (again && !stopped);
    })();
    try { await pending; } finally { pending = null; }
  }
  let unsubscribe;
  try {
    unsubscribe = subscribe(() => { void refresh(); }, (status) => {
      if (stopped) return;
      connected = status === "SUBSCRIBED";
      onState(connected ? "live" : "fallback");
      if (connected) void refresh();
    });
  } catch (error) {
    onState("fallback", error);
  }
  function poll() {
    timer = schedule(async () => {
      await refresh();
      if (!stopped) poll();
    }, interval);
  }
  poll();
  return {
    refresh,
    stop() {
      stopped = true;
      if (timer !== null) cancel(timer);
      unsubscribe?.();
    },
  };
}

export function subscribeToCampus(service, onChange, onStatus) {
  if (!globalThis.supabase) {
    const script = document.createElement("script");
    script.src = "vendor/supabase.js";
    let disconnect;
    script.onload = () => {
      if (globalThis.supabase) disconnect = subscribeToCampus(service, onChange, onStatus);
      else onStatus("CHANNEL_ERROR");
    };
    script.onerror = () => onStatus("CHANNEL_ERROR");
    document.head.append(script);
    return () => {
      script.onload = script.onerror = null;
      script.remove();
      disconnect?.();
    };
  }
  const client = globalThis.supabase.createClient(service.connection.url, service.connection.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const channel = client.channel("campus-map-updates")
    .on("postgres_changes", { event: "*", schema: "public", table: "map_settings", filter: "id=eq.campus" }, onChange)
    .subscribe(onStatus);
  return () => { void client.removeChannel(channel); };
}
