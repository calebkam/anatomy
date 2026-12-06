/* Loads packs from data/. Geometry chunks are fetched only when a part needs them. */
(function (root) {
  'use strict';
  const chunks = new Map(), meshes = new Map();

  async function json(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
    return r.json();
  }
  async function chunk(pack, i) {
    const key = pack.id + '/' + i;
    if (!chunks.has(key)) {
      chunks.set(key, (async () => {
        const r = await fetch(`data/${pack.id}/${pack.chunks[i].file}`);
        if (!r.ok) throw new Error(`Could not load geometry (${r.status})`);
        // hosts that only serve text formats get the same bytes as {"b64": "..."}
        let buf = pack.chunks[i].file.endsWith('.json')
          ? Uint8Array.from(atob((await r.json()).b64), c => c.charCodeAt(0)).buffer
          : await r.arrayBuffer();
        const head = new Uint8Array(buf, 0, 2);
        if (head[0] === 0x1f && head[1] === 0x8b) // some servers already unzip
          buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        return buf;
      })().catch(err => { chunks.delete(key); throw err; }));
    }
    return chunks.get(key);
  }
  root.Data = {
    packs: () => json('data/packs.json'),
    pack: id => json(`data/${id}/pack.json`),
    async mesh(pack, index) {
      const key = pack.id + '/' + index;
      if (!meshes.has(key)) {
        const p = pack.parts[index];
        const buf = await chunk(pack, p.c);
        if (!meshes.has(key)) meshes.set(key, Core.decodePart(p, buf));
      }
      return meshes.get(key);
    }
  };
})(this);
