/* Builds the take-apart kit off the main thread. */
importScripts("core.js?v=0.2.0", "pathology.js?v=0.2.0", "organs.js?v=0.2.0", "kit.js?v=0.2.0");
onmessage = e => {
  try {
    const result = Kit.build(e.data.items, e.data.opts, (progress, text) => postMessage({ progress, text }));
    postMessage({ result }, result.parts.flatMap(p => [p.v.buffer, p.f.buffer]));
  } catch (err) {
    postMessage({ error: String(err && err.message || err) });
  }
};
