/* Module worker: keeps the built solid in memory and re-cuts it on request. */
import Module from '../vendor/manifold.js';
import './cuts.js?v=0.2.4';

const ready = Module().then(wasm => { wasm.setup(); return self.Cuts.create(wasm); });
let queue = Promise.resolve();

onmessage = e => {
  const { id, op, args } = e.data;
  queue = queue.then(async () => {
    try {
      const kernel = await ready;
      const result = op === 'load' ? kernel.load(args) : op === 'auto' ? kernel.auto(args) : op === 'label' ? kernel.label(args) : op === 'unlabel' ? kernel.unlabel() : kernel.compute(args);
      // hand the mesh buffers over without copying them
      const buffers = result && result.pieces ? [].concat(...result.pieces.map(p => [].concat(...p.parts.map(q => [q.v.buffer, q.f.buffer])))) : [];
      postMessage({ id, result: result === undefined ? true : result }, buffers);
    } catch (err) {
      postMessage({ id, error: String(err && err.message || err) });
    }
  });
};
