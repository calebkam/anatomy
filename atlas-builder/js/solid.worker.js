/* Runs the solid builder off the main thread. */
importScripts('core.js?v=0.1.4b');
onmessage = e => {
  try {
    const result = Core.solidify(e.data.groups, e.data.opts, p => postMessage({ progress: p }));
    postMessage({ result }, result.meshes.flatMap(m => [m.v.buffer, m.f.buffer]));
  } catch (err) {
    postMessage({ error: String(err && err.message || err) });
  }
};
