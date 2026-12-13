/* three.js (r128) preview in print space: millimetres, Z up, on the chosen bed. */
(function (root) {
  'use strict';
  function create(host, onPick) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 50000);
    camera.up.set(0, 0, 1);
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x40404a, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 0.55);
    key.position.set(0.5, -1, 0.8);
    camera.add(key); scene.add(camera);
    const model = new THREE.Group(), bed = new THREE.Group();
    const marks = new THREE.Group();
    scene.add(model, bed, marks);

    // translucent cutting plane that can be dragged and tilted
    const plane = new THREE.Group();
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#E5322D', transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    const rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: '#E5322D' }));
    plane.add(sheet, rim);
    plane.visible = false;
    scene.add(plane);
    const gizmo = new THREE.TransformControls(camera, renderer.domElement);
    gizmo.setSpace('local');
    gizmo.setSize(0.8);
    scene.add(gizmo);
    let onPlane = null, dragging = false;

    let queued = false;
    const draw = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
    };
    controls.addEventListener('change', draw);
    gizmo.addEventListener('change', draw);
    gizmo.addEventListener('dragging-changed', e => {
      controls.enabled = !e.value;
      dragging = e.value;
      if (!e.value && onPlane) {
        const n = new THREE.Vector3(0, 0, 1).applyQuaternion(plane.quaternion).normalize();
        onPlane([n.x, n.y, n.z], n.dot(plane.position));
      }
    });
    new ResizeObserver(() => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      draw();
    }).observe(host);

    const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
    let down = null;
    renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('pointerup', e => {
      if (!down || dragging || gizmo.axis || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      pointer.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObjects(model.children)[0];
      if (!hit) { onPick(null, null); return; }
      // report the point in assembled coordinates, even when pieces are spread apart
      const p = hit.point.clone().sub(hit.object.position), n = hit.face.normal.clone();
      if (n.dot(ray.ray.direction) > 0) n.negate();
      onPick(hit.object.userData.id, { p: [p.x, p.y, p.z], n: [n.x, n.y, n.z] });
    });

    function clear(group) {
      for (const child of [...group.children]) {
        group.remove(child);
        child.geometry.dispose();
        child.material.dispose();
      }
    }
    /* See-through view, for looking inside while placing cuts. Display only: exports are never affected. */
    let alpha = 1;
    function fade(m) {
      m.material.transparent = alpha < 1;
      m.material.opacity = alpha;
      m.material.depthWrite = alpha >= 1;
      m.material.needsUpdate = true;
    }
    return {
      opacity(a) { alpha = Math.min(1, Math.max(0.05, a)); model.children.forEach(fade); draw(); },
      /* items: [{id, v, f, colour, offset?, flat?}] */
      show(items) {
        clear(model);
        for (const it of items) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(it.v, 3));
          g.setIndex(new THREE.BufferAttribute(it.f, 1));
          if (!it.flat) g.computeVertexNormals();
          const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: it.colour, roughness: 0.62, metalness: 0.02, side: THREE.DoubleSide, flatShading: !!it.flat }));
          if (it.offset) m.position.set(...it.offset);
          m.userData.id = it.id;
          fade(m);
          model.add(m);
        }
        draw();
      },
      /* cut: {n, d, size, mode} or null. done(n, d) is called after a drag. */
      cutPlane(cut, done) {
        onPlane = done || null;
        plane.visible = !!cut;
        if (!cut) { gizmo.detach(); draw(); return; }
        const n = new THREE.Vector3(...cut.n).normalize();
        plane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        const centre = new THREE.Vector3(...cut.centre);
        plane.position.copy(centre).addScaledVector(n, cut.d - n.dot(centre));
        sheet.scale.set(cut.size, cut.size, 1);
        rim.scale.set(cut.size, cut.size, 1);
        gizmo.attach(plane);
        gizmo.setMode(cut.mode);
        gizmo.showX = gizmo.showY = cut.mode === 'rotate';
        gizmo.showZ = cut.mode === 'translate';
        draw();
      },
      /* pockets: [{p, n, geometry:{type, dia, w, l, depth, turn}, colour}] drawn through the model */
      marks(list) {
        clear(marks);
        for (const k of list) {
          const box = k.shape === 'block' ? new THREE.BoxGeometry(k.w, k.l, k.height) : new THREE.CylinderGeometry(k.dia / 2, k.dia / 2, k.height, 32);
          if (k.shape !== 'block') box.rotateX(Math.PI / 2);
          if (k.turn) box.rotateZ(k.turn * Math.PI / 180);
          const line = new THREE.LineSegments(new THREE.EdgesGeometry(box, 20), new THREE.LineBasicMaterial({ color: k.colour, depthTest: false, transparent: true }));
          box.dispose();
          const n = new THREE.Vector3(...k.n).normalize(), u = new THREE.Vector3(...k.u);
          line.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, new THREE.Vector3().crossVectors(n, u), n));
          line.position.set(...k.p);
          line.renderOrder = 5;
          marks.add(line);
        }
        draw();
      },
      paint(colourOf, selected) {
        for (const m of model.children) {
          if (m.userData.id !== null) m.material.color.set(colourOf(m.userData.id));
          m.material.emissive.set(selected !== null && m.userData.id === selected ? '#7a4a00' : '#000000');
        }
        draw();
      },
      bed(size, gridColour, edgeColour, outside) {
        clear(bed);
        const [w, d, h] = size, pts = [];
        for (let x = 0; x <= w + 0.1; x += 20) pts.push(x - w/2, -d/2, 0, x - w/2, d/2, 0);
        for (let y = 0; y <= d + 0.1; y += 20) pts.push(-w/2, y - d/2, 0, w/2, y - d/2, 0);
        const grid = new THREE.BufferGeometry();
        grid.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        bed.add(new THREE.LineSegments(grid, new THREE.LineBasicMaterial({ color: gridColour })));
        const box = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, d, h));
        box.translate(0, 0, h / 2);
        bed.add(new THREE.LineSegments(box, new THREE.LineBasicMaterial({ color: outside ? '#e0483c' : edgeColour, transparent: true, opacity: outside ? 0.9 : 0.35 })));
        draw();
      },
      frame(size) {
        const r = Math.max(30, Math.hypot(...size) / 2);
        const dist = r / Math.sin(camera.fov * Math.PI / 360) / Math.min(1, camera.aspect) * 1.05;
        controls.target.set(0, 0, size[2] / 2);
        camera.position.set(dist * 0.35, -dist * 0.9, size[2] / 2 + dist * 0.28);
        camera.near = dist / 200; camera.far = dist * 20;
        camera.updateProjectionMatrix();
        controls.update();
        draw();
      }
    };
  }
  root.Viewer = { create };
})(this);
