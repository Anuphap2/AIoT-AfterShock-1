import {
  Box3, DirectionalLight, EdgesGeometry, LineBasicMaterial, LineSegments, Mesh,
  MeshPhysicalMaterial, OrthographicCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export async function createDeviceViewer(canvas: HTMLCanvasElement, signal: AbortSignal, assembled: boolean) {
  const { scene: device } = await new GLTFLoader().loadAsync(assembled ? '/models/esp32-assembled.glb' : '/models/esp32.glb');
  function disposeModel() {
    device.traverse(node => {
      if (node instanceof Mesh || node instanceof LineSegments) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }
  if (signal.aborted) {
    disposeModel();
    return;
  }

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 5);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  // Leave the wheel available to scroll the dashboard.
  controls.enableZoom = false;
  const room = new RoomEnvironment();
  const generator = new PMREMGenerator(renderer);
  const environment = generator.fromScene(room);
  generator.dispose();
  room.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.42;
  const key = new DirectionalLight(0xfff8ef, 1.28);
  key.position.set(-3, 5, 4);
  const rim = new DirectionalLight(0xdceaff, 0.72);
  rim.position.set(3, 3, -4);
  scene.add(device, key, rim);

  // The dashboard sits behind a transparent canvas, outside the refraction pass.
  device.traverse(node => {
    if (!(node instanceof Mesh) || !(node.material instanceof MeshPhysicalMaterial)) return;
    const mat = node.material;
    mat.transmission = 0;
    if (mat.name === 'Acrylic') {
      mat.color.setHex(0xacc7e2);
      mat.transparent = true;
      mat.opacity = 0.21;
      mat.depthWrite = false;
      node.add(new LineSegments(new EdgesGeometry(node.geometry, 22),
        new LineBasicMaterial({ color: 0x7690aa, transparent: true, opacity: 0.56 })));
    }
  });

  const render = () => renderer.render(scene, camera);
  const size = new Vector3();
  let wiring = false;
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const span = Math.hypot(size.x, size.z);
    const height = wiring
      ? Math.max(size.z + 0.038, size.x * h / w) * 1.12
      : Math.max(Math.hypot(span, size.y), span * h / w) * 1.06;
    camera.top = height / 2;
    camera.right = camera.top * w / h;
    camera.left = -camera.right;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    render();
  }

  function show(part: string) {
    wiring = part === 'Wiring' || part.startsWith('Cable_');
    const bounds = new Box3();
    for (const obj of device.children) {
      const board = obj.name === 'Layer4_Boards' || obj.name === 'ADXL345_Sensor';
      const cable = obj.name.startsWith('Cable_');
      obj.visible = wiring
        ? board || obj.name === 'Layer3_Components' || obj.name === 'Wiring' ||
          (cable && (part === 'Wiring' || obj.name === part))
        : !part || obj.name === part || (part === 'Layer4_Boards' && board);
      if (obj.visible) bounds.expandByObject(obj);
    }
    bounds.getSize(size);
    bounds.getCenter(controls.target);
    camera.position.copy(controls.target).add(
      wiring ? new Vector3(0, 1, 0.12) :
        part || assembled ? new Vector3(0.48, 0.96, 1) : new Vector3(0.54, 0.38, 1)
    );
    camera.zoom = 1;
    controls.update();
    resize();
  }
  show('');
  controls.addEventListener('change', render);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  signal.addEventListener('abort', () => {
    observer.disconnect();
    controls.dispose();
    environment.dispose();
    disposeModel();
    renderer.dispose();
  }, { once: true });

  return {
    show,
    setLed(level: number) {
      device.traverse(node => {
        if (!(node instanceof Mesh) || !node.material.name.startsWith('Lens L')) return;
        const mat = node.material;
        const lit = mat.name === 'Lens L' + level;
        mat.emissiveIntensity = lit ? 5 : 0.08;
        mat.color.copy(mat.emissive).multiplyScalar(lit ? 4 : 1.35);
      });
      render();
    },
    zoom(factor: number) {
      camera.zoom = Math.max(0.65, Math.min(camera.zoom * factor, 4));
      camera.updateProjectionMatrix();
      render();
    },
  };
}
