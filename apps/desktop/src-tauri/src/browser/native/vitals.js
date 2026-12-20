// A point-in-time sample from Chromium's buffered performance entries.
// Unsupported metrics and interactions that haven't happened stay null.
(async () => {
  const supported = PerformanceObserver.supportedEntryTypes;
  const buffered = async type => {
    if (!supported.includes(type)) return [];
    return new Promise(resolve => {
      const values = [];
      const observer = new PerformanceObserver(list => values.push(...list.getEntries()));
      observer.observe({ type, buffered: true, ...(type === "event" && { durationThreshold: 16 }) });
      setTimeout(() => {
        values.push(...observer.takeRecords());
        observer.disconnect();
        resolve(values);
      }, 120);
    });
  };
  const [paint, shifts, events] = await Promise.all([
    buffered("largest-contentful-paint"), buffered("layout-shift"), buffered("event"),
  ]);
  let cls = 0, start = -Infinity, previous = -Infinity, sum = 0;
  for (const item of shifts) {
    if (item.hadRecentInput) continue;
    if (item.startTime - previous >= 1000 || item.startTime - start >= 5000) {
      start = item.startTime;
      sum = 0;
    }
    previous = item.startTime;
    sum += item.value;
    cls = Math.max(cls, sum);
  }
  const latency = new Map();
  for (const item of events) {
    if (!item.interactionId) continue;
    latency.set(item.interactionId, Math.max(latency.get(item.interactionId) || 0, item.duration));
  }
  const durations = Array.from(latency.values()).sort((a, b) => b - a);
  const index = Math.min(durations.length - 1, Math.floor((performance.interactionCount ?? durations.length) / 50));
  return {
    ttfbMs: performance.getEntriesByType("navigation")[0]?.responseStart ?? null,
    fcpMs: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    lcpMs: paint.at(-1)?.startTime ?? null,
    inpMs: durations[index] ?? null,
    cls: supported.includes("layout-shift") ? cls : null, raw: null,
  };
})()
