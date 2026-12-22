'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// The 3D viewer: loads the .glb, frames it, and lets the page read and set the camera view.
// Rhino exports glTF Y-up, so Rhino's Front view (from -Y) is +Z here and Right is +X.
const DIRS = {
  '3d': [1, 0.75, 1.25],
  front: [0, 0, 1],
  side: [1, 0, 0],
  top: [0, 1, 0.0001],
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const ModelStage = forwardRef(function ModelStage({ src, onView }, ref) {
  const host = useRef(null);
  const api = useRef({});
  const [state, setState] = useState({ phase: 'loading', pct: 0, err: '' });

  useEffect(() => {
    const el = host.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#FBFAF8');
    scene.add(new THREE.HemisphereLight('#ffffff', '#b9b6b1', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(3, 5, 4); scene.add(sun);
    const fill = new THREE.DirectionalLight('#ffffff', 0.8); fill.position.set(-4, 2, -3); scene.add(fill);
    const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.01, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.1;
    let raf = 0, tween = null, center = new THREE.Vector3(), radius = 1, alive = true;

    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
      camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(size); ro.observe(el); size();

    const flyTo = (pos, target, ms = 650) => {
      tween = { t0: performance.now(), ms, p0: camera.position.clone(), t0v: controls.target.clone(), p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...target) };
    };
    const viewOf = (name, zoom = 1) => {
      const d = new THREE.Vector3(...DIRS[name]).normalize();
      const dist = (radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.05 / zoom;
      return { pos: center.clone().addScaledVector(d, dist).toArray(), target: center.toArray() };
    };
    api.current = {
      view: () => ({ pos: camera.position.toArray(), target: controls.target.toArray() }),
      go: (v) => v && flyTo(v.pos, v.target),
      preset: (name) => { const v = viewOf(name); flyTo(v.pos, v.target); },
      zoom: (f) => { const off = camera.position.clone().sub(controls.target).multiplyScalar(f); flyTo(controls.target.clone().add(off).toArray(), controls.target.toArray(), 300); },
      rotate: (deg) => {
        const off = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180);
        flyTo(controls.target.clone().add(off).toArray(), controls.target.toArray(), 300);
      },
    };
    controls.addEventListener('start', () => { tween = null; onView?.('free'); });

    const loop = () => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (tween) {
        const k = Math.min(1, (performance.now() - tween.t0) / tween.ms), e = ease(k);
        camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.t0v, tween.t1, e);
        if (k >= 1) tween = null;
      }
      controls.update();
      renderer.render(scene, camera);
    };

    const draco = new DRACOLoader(); draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
    loader.load(src, (gltf) => {
      if (!alive) return;
      const model = gltf.scene;
      scene.add(model);
      const box = new THREE.Box3().setFromObject(model);
      box.getCenter(center);
      radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-3);
      camera.near = radius / 100; camera.far = radius * 100; camera.updateProjectionMatrix();
      controls.minDistance = radius * 0.2; controls.maxDistance = radius * 12;
      // A faint floor grid under the model, for scale and orientation.
      const grid = new THREE.GridHelper(radius * 6, 24, '#CFCCC7', '#E4E1DC');
      grid.position.set(center.x, box.min.y, center.z); scene.add(grid);
      const v = viewOf('3d'); camera.position.set(...v.pos); controls.target.set(...v.target);
      setState({ phase: 'ready', pct: 100, err: '' });
    }, (p) => {
      if (p.total) setState((s) => ({ ...s, pct: Math.round((p.loaded / p.total) * 100) }));
    }, (e) => {
      console.error(e);
      setState({ phase: 'error', pct: 0, err: 'The model could not be loaded. Refresh the page, or email info@arcana.work.' });
    });
    loop();
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); draco.dispose(); el.removeChild(renderer.domElement); };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    view: () => api.current.view?.(), go: (v) => api.current.go?.(v), preset: (n) => api.current.preset?.(n),
    zoom: (f) => api.current.zoom?.(f), rotate: (d) => api.current.rotate?.(d),
  }), []);

  return (
    <div ref={host} style={{ position: 'absolute', inset: 0, touchAction: 'none', cursor: 'grab' }} role="img" aria-label="3D model. Drag to orbit, scroll or pinch to zoom, right-drag to pan, or use the view buttons.">
      {state.phase !== 'ready' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: state.phase === 'error' ? '#A8322C' : '#55524F', fontSize: 14, padding: 24, textAlign: 'center', pointerEvents: 'none' }}>
          {state.phase === 'error' ? state.err : `Loading the model${state.pct ? ` · ${state.pct}%` : '…'}`}
        </div>
      )}
    </div>
  );
});
export default ModelStage;
