/**
 * Bộ dựng cảnh Three.js low-poly pastel cho "Hòn Đảo Bay".
 * Không sử dụng bất kỳ file tài nguyên ngoài nào — mọi mô hình, texture và hạt đều tạo bằng code.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  GameWorldState,
  PlatformState,
  StepEvent,
  sampleSupportHeightBelow,
} from './gameLogic';

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
}

interface CloudPuffData {
  baseX: number;
  baseY: number;
  baseZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  speed: number;
  phase: number;
}

interface RobotRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  antennaTip: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  shadowDisc: THREE.Mesh;
}

interface DroneRig {
  root: THREE.Group;
  ring: THREE.Mesh;
  eye: THREE.Mesh;
  eyeMat: THREE.MeshStandardMaterial;
  telegraphRing: THREE.Mesh;
  telegraphMat: THREE.MeshBasicMaterial;
}

interface PortalRig {
  root: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  vortex: THREE.Mesh;
  vortexMat: THREE.MeshBasicMaterial;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  pointLight: THREE.PointLight;
}

// Bộ nhớ tạm tái sử dụng mỗi khung hình (zero GC trong requestAnimationFrame)
const _obj = new THREE.Object3D();
const _color = new THREE.Color();
const _camGoal = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3(0, 1.5, 0);

/** Kiểm tra môi trường software WebGL (SwiftShader / llvmpipe) từ GPU string */
export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/** Tạo bump map hạt đá/cỏ nhẹ bằng Canvas 2D để bề mặt low-poly có chiều sâu vật liệu */
function createProceduralNoiseBump(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = 110 + (seed % 50);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

/** Tạo texture bóng tiếp đất tròn mềm bằng Canvas 2D */
function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(38, 45, 78, 0.55)');
  grad.addColorStop(0.6, 'rgba(38, 45, 78, 0.22)');
  grad.addColorStop(1, 'rgba(38, 45, 78, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class FloatingIslandScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly isSoftwareGl: boolean;

  private readonly envRT: THREE.WebGLRenderTarget | null = null;
  private readonly movingMeshes = new Map<string, THREE.Group>();
  private readonly checkpointBeacons: { ring: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  private readonly droneRigs: DroneRig[] = [];
  private readonly robot: RobotRig;
  private readonly portal: PortalRig;

  // InstancedMesh tối ưu cho 12 tinh thể, 48 hạt lấp lánh quanh tinh thể, 110 cụm mây và 160 hạt hiệu ứng
  private readonly crystalInstanced: THREE.InstancedMesh;
  private readonly sparkleInstanced: THREE.InstancedMesh;
  private readonly cloudInstanced: THREE.InstancedMesh;
  private readonly cloudData: CloudPuffData[] = [];
  private readonly particleInstanced: THREE.InstancedMesh;
  private readonly particles: PooledParticle[] = [];
  private particleCursor = 0;

  private readonly bumpTex: THREE.CanvasTexture;
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private contextLost = false;

  constructor(container: HTMLElement, world: GameWorldState) {
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc2e2ff);
    this.scene.fog = new THREE.FogExp2(0xd2e8ff, 0.0056);

    // Tạo Studio Environment Map bằng RoomEnvironment (vừa đủ để tinh thể & kính robot sáng đẹp mà không làm bệt màu)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.15, 280);
    this.camera.position.set(16, 14, 18);

    this.bumpTex = createProceduralNoiseBump();
    this.shadowTex = createContactShadowTexture();

    this.buildSkyAndLights();
    this.buildWorldGeometry(world);
    this.robot = this.buildRobot();
    this.scene.add(this.robot.root);
    this.scene.add(this.robot.shadowDisc);

    this.portal = this.buildPortal(world.portal.x, world.portal.y, world.portal.z);
    this.scene.add(this.portal.root);

    world.drones.forEach((d) => {
      const rig = this.buildDrone(d.archetype);
      rig.root.position.set(d.x, d.y, d.z);
      this.scene.add(rig.root);
      this.droneRigs.push(rig);
    });

    this.crystalInstanced = this.buildCrystalInstances(world.crystals.length);
    this.sparkleInstanced = this.buildSparkleInstances(world.crystals.length * 4);
    this.cloudInstanced = this.buildCloudInstances();
    this.particleInstanced = this.buildParticlePool(160);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Đặt khung hình ban đầu và vẽ ngay lập tức để không bị màn hình trống khi mở
    this.syncFromWorld(world, 0.016, true);
    this.render();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposableMats.push(m);
    return m;
  }

  private buildSkyAndLights(): void {
    // Vòm trời pastel gradient (xanh da trời -> tím nhạt -> vàng kem ở chân trời)
    const skyGeo = this.trackGeo(new THREE.SphereGeometry(195, 24, 16));
    const skyMat = this.trackMat(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          topColor: { value: new THREE.Color(0x7cc4f5) },
          midColor: { value: new THREE.Color(0xd7ccfa) },
          bottomColor: { value: new THREE.Color(0xfff1d6) },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 bottomColor;
          varying vec3 vWorldPos;
          void main() {
            float h = normalize(vWorldPos).y;
            vec3 col = mix(bottomColor, midColor, smoothstep(-0.18, 0.16, h));
            col = mix(col, topColor, smoothstep(0.12, 0.72, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(skyDome);

    // Mặt trời vàng kem dịu nhẹ ở xa
    const sunDisc = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(7.5, 16, 12)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff5cf, fog: false }))
    );
    sunDisc.position.set(68, 72, -88);
    this.scene.add(sunDisc);

    // Ánh sáng bầu trời pastel cân đối tạo tương phản sáng-tối rõ khối low-poly
    const hemi = new THREE.HemisphereLight(0xb8e0ff, 0x917cb8, 0.62);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    // Ánh nắng ấm chính + đổ bóng mềm
    const sunLight = new THREE.DirectionalLight(0xffebc2, 1.85);
    sunLight.position.set(42, 58, 26);
    sunLight.target.position.set(16, 1, -22);
    this.scene.add(sunLight.target);
    if (!this.isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 10;
      sunLight.shadow.camera.far = 150;
      sunLight.shadow.camera.left = -46;
      sunLight.shadow.camera.right = 46;
      sunLight.shadow.camera.top = 46;
      sunLight.shadow.camera.bottom = -46;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.03;
    }
    this.scene.add(sunLight);

    // Đèn viền tím nhạt tạo nổi khối nhân vật và đảo
    const rimLight = new THREE.DirectionalLight(0xc9b3ff, 0.55);
    rimLight.position.set(-34, 22, -46);
    this.scene.add(rimLight);
  }

  private buildWorldGeometry(world: GameWorldState): void {
    const grassColors: Record<number, number> = {
      1: 0x67cc8c, // Xanh bạc hà đậm vừa - Đảo Bình Minh
      2: 0x6ec7be, // Ngọc lam pastel rõ khối - Đảo Oải Hương
      3: 0xf2ca6e, // Vàng kem ấm - Đảo Hoàng Hôn
    };
    const rockColors: Record<number, number> = {
      1: 0xa894c8, // Đá tím oải hương
      2: 0x9980c4, // Đá tím pastel
      3: 0xc99bb5, // Đá hồng thạch anh
    };

    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd9a87e,
        roughness: 0.84,
        metalness: 0.05,
        flatShading: true,
      })
    );
    const postMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9b745a,
        roughness: 0.88,
        flatShading: true,
      })
    );
    const ropeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf5e3be,
        roughness: 0.9,
      })
    );
    const stoneStepMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeae2f2,
        roughness: 0.78,
        metalness: 0.05,
        bumpMap: this.bumpTex,
        bumpScale: 0.04,
        flatShading: true,
      })
    );

    world.platforms.forEach((p) => {
      if (p.id === 'island-1') {
        this.buildMainIsland1(p, grassColors[1], rockColors[1]);
      } else if (p.id === 'island-2') {
        this.buildMainIslandBox(p, grassColors[2], rockColors[2], 7.8);
      } else if (p.id === 'island-3') {
        this.buildMainIslandBox(p, grassColors[3], rockColors[3], 9.2);
      } else if (p.id === 'bridge-1-2') {
        this.buildWoodenBridge(p, woodMat, postMat, ropeMat);
      } else if (p.moving) {
        const g = this.buildMovingPlatform(p);
        this.movingMeshes.set(p.id, g);
        this.scene.add(g);
      } else {
        // Bậc đá / bệ nâng cố định
        this.buildStoneTerrace(p, stoneStepMat, grassColors[p.islandIndex] ?? 0x99d9d2);
      }
    });

    // Trang trí cây cối low-poly (tổ hợp 4–6 khối), đá tảng, cổng chào khởi đầu và cột mốc checkpoint
    this.buildStartArchway(0, 0, -6.2);
    this.buildIslandDecorations();
    this.buildCheckpoints(world);
  }

  private buildMainIsland1(p: PlatformState, grassHex: number, rockHex: number): void {
    const group = new THREE.Group();
    group.position.set(p.currX, p.currTopY, p.currZ);

    const grassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: grassHex,
        roughness: 0.82,
        metalness: 0.02,
        bumpMap: this.bumpTex,
        bumpScale: 0.05,
        flatShading: true,
      })
    );
    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: rockHex,
        roughness: 0.92,
        metalness: 0.04,
        flatShading: true,
      })
    );
    const deepRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9b8ab8,
        roughness: 0.95,
        flatShading: true,
      })
    );

    // Mặt cỏ đa giác 12 cạnh
    const topGeo = this.trackGeo(new THREE.CylinderGeometry(p.radius, p.radius * 0.97, 0.9, 12));
    const topMesh = new THREE.Mesh(topGeo, grassMat);
    topMesh.position.y = -0.45;
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    group.add(topMesh);

    // Khối đá thuôn nhọn đặc trưng đảo bay low-poly
    const midGeo = this.trackGeo(new THREE.CylinderGeometry(p.radius * 0.93, p.radius * 0.52, 4.2, 10));
    const midMesh = new THREE.Mesh(midGeo, rockMat);
    midMesh.position.y = -3.0;
    midMesh.castShadow = true;
    group.add(midMesh);

    const tipGeo = this.trackGeo(new THREE.ConeGeometry(p.radius * 0.54, 5.2, 8));
    tipGeo.rotateX(Math.PI);
    const tipMesh = new THREE.Mesh(tipGeo, deepRockMat);
    tipMesh.position.y = -7.6;
    group.add(tipMesh);

    // Đá nhỏ bay lơ lửng dưới gầm đảo
    const subOffsets = [
      [-6.5, -5.2, 4.5, 1.4],
      [7.2, -4.8, -3.8, 1.1],
      [-2.2, -9.2, -5.0, 0.95],
    ];
    subOffsets.forEach(([sx, sy, sz, sr]) => {
      const m = new THREE.Mesh(
        this.trackGeo(new THREE.DodecahedronGeometry(sr, 0)),
        deepRockMat
      );
      m.position.set(sx, sy, sz);
      group.add(m);
    });

    // Lối đá lát dẫn từ spawn hướng về cầu gỗ (nâng Y +0.025 tránh Z-fighting)
    const pathMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf7eed8, roughness: 0.86, flatShading: true })
    );
    for (let z = 3.2; z >= -8.8; z -= 2.2) {
      const slab = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.85, 0.95, 0.08, 7)),
        pathMat
      );
      slab.position.set((Math.sin(z * 1.4) * 0.45), 0.03, z);
      slab.receiveShadow = true;
      group.add(slab);
    }

    this.scene.add(group);
  }

  private buildMainIslandBox(
    p: PlatformState,
    grassHex: number,
    rockHex: number,
    spireDepth: number
  ): void {
    const group = new THREE.Group();
    group.position.set(p.currX, p.currTopY, p.currZ);

    const grassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: grassHex,
        roughness: 0.82,
        bumpMap: this.bumpTex,
        bumpScale: 0.05,
        flatShading: true,
      })
    );
    const rockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: rockHex,
        roughness: 0.92,
        flatShading: true,
      })
    );
    const accentRockMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9582b5,
        roughness: 0.94,
        flatShading: true,
      })
    );

    const w = p.halfW * 2;
    const d = p.halfD * 2;

    // Mặt cỏ trên phẳng hoàn toàn khớp collider
    const topMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(w, 0.95, d)),
      grassMat
    );
    topMesh.position.y = -0.475;
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    group.add(topMesh);

    // Tầng đá thu hẹp bên dưới
    const underGeo = this.trackGeo(
      new THREE.CylinderGeometry(Math.max(p.halfW, p.halfD) * 1.08, Math.min(p.halfW, p.halfD) * 0.45, spireDepth * 0.65, 8)
    );
    underGeo.rotateY(Math.PI / 8);
    const underMesh = new THREE.Mesh(underGeo, rockMat);
    underMesh.position.y = -0.95 - spireDepth * 0.32;
    underMesh.castShadow = true;
    group.add(underMesh);

    // Chóp đá dưới cùng
    const tipGeo = this.trackGeo(
      new THREE.ConeGeometry(Math.min(p.halfW, p.halfD) * 0.48, spireDepth * 0.6, 6)
    );
    tipGeo.rotateX(Math.PI);
    const tipMesh = new THREE.Mesh(tipGeo, accentRockMat);
    tipMesh.position.y = -0.95 - spireDepth * 0.92;
    group.add(tipMesh);

    // Các mảnh đá nhỏ bay quanh chân đảo
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.5;
      const rock = new THREE.Mesh(
        this.trackGeo(new THREE.DodecahedronGeometry(1.0 + (i % 2) * 0.45, 0)),
        accentRockMat
      );
      rock.position.set(
        Math.cos(ang) * (p.halfW * 0.85),
        -3.8 - (i % 3) * 1.4,
        Math.sin(ang) * (p.halfD * 0.85)
      );
      group.add(rock);
    }

    this.scene.add(group);
  }

  private buildStoneTerrace(
    p: PlatformState,
    stoneMat: THREE.Material,
    capColor: number
  ): void {
    const group = new THREE.Group();
    group.position.set(p.currX, p.currTopY, p.currZ);

    const w = p.halfW * 2;
    const d = p.halfD * 2;
    const capH = 0.24;

    const capMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: capColor,
        roughness: 0.8,
        flatShading: true,
      })
    );

    const cap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w, capH, d)), capMat);
    cap.position.y = -capH / 2;
    cap.receiveShadow = true;
    cap.castShadow = true;
    group.add(cap);

    const bodyH = Math.max(0.4, p.thickness - capH);
    const body = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(w - 0.16, bodyH, d - 0.16)),
      stoneMat
    );
    body.position.y = -capH - bodyH / 2;
    body.receiveShadow = true;
    body.castShadow = true;
    group.add(body);

    this.scene.add(group);
  }

  private buildWoodenBridge(
    p: PlatformState,
    woodMat: THREE.Material,
    postMat: THREE.Material,
    ropeMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    group.position.set(p.currX, p.currTopY, p.currZ);

    const plankCount = 15;
    const totalLen = p.halfD * 2;
    const plankGeo = this.trackGeo(new THREE.BoxGeometry(p.halfW * 2, 0.22, totalLen / plankCount - 0.12));

    for (let i = 0; i < plankCount; i++) {
      const z = -p.halfD + ((i + 0.5) / plankCount) * totalLen;
      const plank = new THREE.Mesh(plankGeo, woodMat);
      plank.position.set(0, -0.11, z);
      plank.receiveShadow = true;
      plank.castShadow = true;
      group.add(plank);
    }

    // Dầm dọc gầm cầu
    const beamGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.26, totalLen));
    [-1.45, 1.45].forEach((bx) => {
      const beam = new THREE.Mesh(beamGeo, postMat);
      beam.position.set(bx, -0.32, 0);
      group.add(beam);
    });

    // Trụ lan can và dây thừng hai bên cầu
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 1.25, 6));
    const railGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, totalLen, 6));
    railGeo.rotateX(Math.PI / 2);

    [-p.halfW + 0.14, p.halfW - 0.14].forEach((px) => {
      for (let i = 0; i <= 4; i++) {
        const pz = -p.halfD + 0.4 + (i / 4) * (totalLen - 0.8);
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(px, 0.55, pz);
        post.castShadow = true;
        group.add(post);
      }
      const railTop = new THREE.Mesh(railGeo, ropeMat);
      railTop.position.set(px, 0.98, 0);
      group.add(railTop);
      const railMid = new THREE.Mesh(railGeo, ropeMat);
      railMid.position.set(px, 0.52, 0);
      group.add(railMid);
    });

    this.scene.add(group);
  }

  private buildMovingPlatform(p: PlatformState): THREE.Group {
    const group = new THREE.Group();
    group.position.set(p.currX, p.currTopY, p.currZ);

    const w = p.halfW * 2;
    const d = p.halfD * 2;

    const topMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffe49e,
        roughness: 0.48,
        metalness: 0.15,
        flatShading: true,
      })
    );
    const trimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9f85d4,
        roughness: 0.55,
        metalness: 0.25,
        flatShading: true,
      })
    );
    const coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x62f0ff,
        emissive: 0x35d6f5,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      })
    );

    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w, 0.34, d)), topMat);
    deck.position.y = -0.17;
    deck.receiveShadow = true;
    deck.castShadow = true;
    group.add(deck);

    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w * 0.82, 0.42, d * 0.82)), trimMat);
    base.position.y = -0.55;
    base.castShadow = true;
    group.add(base);

    // Lõi tinh thể phát sáng đẩy bệ bay lơ lửng
    const thruster = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.55, 0)), coreMat);
    thruster.position.y = -1.05;
    group.add(thruster);

    return group;
  }

  private buildStartArchway(x: number, y: number, z: number): void {
    const arch = new THREE.Group();
    arch.position.set(x, y, z);

    const pillarMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf4ecf8, roughness: 0.72, flatShading: true })
    );
    const capMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf7d070, roughness: 0.38, metalness: 0.35 })
    );

    const pillarGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.42, 3.6, 7));
    [-2.5, 2.5].forEach((px) => {
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(px, 1.8, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      arch.add(pillar);

      const lantern = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.32, 0)), capMat);
      lantern.position.set(px, 3.85, 0);
      arch.add(lantern);
    });

    const beam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.9, 0.42, 0.65)), pillarMat);
    beam.position.set(0, 3.65, 0);
    beam.castShadow = true;
    arch.add(beam);

    this.scene.add(arch);
  }

  /** Tạo cây low-poly pastel (tổ hợp thân + 3 tầng tán lá) & đá trang trí */
  private buildLowPolyTree(x: number, y: number, z: number, scale: number, tintHex: number): void {
    const tree = new THREE.Group();
    tree.position.set(x, y, z);
    tree.scale.setScalar(scale);

    const trunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa47b60, roughness: 0.9, flatShading: true })
    );
    const leafMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: tintHex, roughness: 0.78, flatShading: true })
    );

    const trunk = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.18, 0.3, 1.5, 6)),
      trunkMat
    );
    trunk.position.y = 0.75;
    trunk.castShadow = true;
    tree.add(trunk);

    const c1 = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.25, 1.8, 7)), leafMat);
    c1.position.y = 1.9;
    c1.castShadow = true;
    tree.add(c1);

    const c2 = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.95, 1.5, 7)), leafMat);
    c2.position.y = 2.85;
    c2.castShadow = true;
    tree.add(c2);

    const c3 = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.58, 1.15, 6)), leafMat);
    c3.position.y = 3.65;
    c3.castShadow = true;
    tree.add(c3);

    this.scene.add(tree);
  }

  private buildIslandDecorations(): void {
    // Cây trên Đảo 1 (Đảo Bình Minh)
    this.buildLowPolyTree(-7.5, 0, 2.5, 1.1, 0x72d198);
    this.buildLowPolyTree(-6.8, 0, -5.8, 0.9, 0x93e2b5);
    this.buildLowPolyTree(7.4, 0, 4.2, 1.05, 0x7fdba6);
    this.buildLowPolyTree(6.8, 0, -6.5, 0.85, 0xf2c6d4); // Cây hoa anh đào pastel

    // Cây trên Đảo 2 (Đảo Oải Hương)
    this.buildLowPolyTree(-8.0, 1.2, -26.0, 0.95, 0xb99ce8);
    this.buildLowPolyTree(8.0, 1.2, -25.8, 1.0, 0x89d6c5);
    this.buildLowPolyTree(-7.8, 1.2, -38.5, 1.1, 0xcab0f2);
    this.buildLowPolyTree(7.8, 1.2, -38.4, 0.9, 0x8cdbc9);

    // Cây trên Đảo 3 (Đảo Hoàng Hôn)
    this.buildLowPolyTree(28.5, 3.6, -20.0, 1.05, 0xf7b98b);
    this.buildLowPolyTree(28.8, 3.6, -36.0, 0.95, 0xf4c4d4);
    this.buildLowPolyTree(44.0, 3.6, -20.2, 1.0, 0xf6c78c);
    this.buildLowPolyTree(44.2, 3.6, -35.8, 1.1, 0xf2b5c8);

    // Cụm đá trang trí thấp quanh rìa các đảo
    const boulderMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe3dcf0, roughness: 0.86, flatShading: true })
    );
    const boulders: [number, number, number, number][] = [
      [-8.5, 0.35, -0.5, 0.7],
      [8.2, 0.3, 1.2, 0.6],
      [-5.2, 1.5, -39.0, 0.75],
      [5.5, 1.5, -38.8, 0.65],
      [31.5, 3.9, -20.5, 0.7],
      [31.2, 3.9, -35.8, 0.65],
    ];
    boulders.forEach(([x, y, z, r]) => {
      const m = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(r, 0)), boulderMat);
      m.position.set(x, y, z);
      m.scale.set(1.2, 0.75, 1.0);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    });
  }

  private buildCheckpoints(world: GameWorldState): void {
    const padMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf4effa, roughness: 0.6, metalness: 0.15, flatShading: true })
    );

    world.checkpoints.forEach((cp, idx) => {
      const group = new THREE.Group();
      group.position.set(cp.x, cp.y, cp.z);

      const base = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(1.45, 1.65, 0.14, 8)),
        padMat
      );
      base.position.y = 0.07;
      base.receiveShadow = true;
      group.add(base);

      const ringMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: idx === 0 ? 0x5ce1e6 : 0xb8a8d8,
          emissive: idx === 0 ? 0x2ec4d6 : 0x4b3f6b,
          emissiveIntensity: idx === 0 ? 0.9 : 0.25,
          roughness: 0.25,
        })
      );
      const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(1.15, 0.09, 8, 24)), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.17;
      group.add(ring);

      this.checkpointBeacons.push({ ring, mat: ringMat });
      this.scene.add(group);
    });
  }

  /** Dựng chú robot tổ hợp 10 bộ phận (gốc toạ độ ở giữa bàn chân y = 0) */
  private buildRobot(): RobotRig {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff5e4,
        roughness: 0.4,
        metalness: 0.14,
      })
    );
    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x5c94f0,
        roughness: 0.42,
        metalness: 0.22,
      })
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf6b94e,
        roughness: 0.3,
        metalness: 0.45,
      })
    );
    const visorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b2440,
        roughness: 0.12,
        metalness: 0.65,
      })
    );
    const eyeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x67f5ff,
        emissive: 0x42e8ff,
        emissiveIntensity: 1.2,
        roughness: 0.1,
      })
    );
    const footMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x435170,
        roughness: 0.65,
        metalness: 0.2,
      })
    );

    // Thân chính
    const torso = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.68, 0.64, 0.48)), bodyMat);
    torso.position.y = 0.78;
    torso.castShadow = true;
    bodyPivot.add(torso);

    // Huy hiệu ngực phát sáng
    const chestCore = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10)), eyeMat);
    chestCore.rotation.x = Math.PI / 2;
    chestCore.position.set(0, 0.82, 0.24);
    bodyPivot.add(chestCore);

    // Ba lô phản lực sau lưng
    const jetpack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.42, 0.22)), goldMat);
    jetpack.position.set(0, 0.82, -0.32);
    jetpack.castShadow = true;
    bodyPivot.add(jetpack);

    // Đầu robot + kính đen + 2 mắt phát sáng + ăng-ten
    const head = new THREE.Group();
    head.position.set(0, 1.15, 0);

    const headBox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.62, 0.48, 0.52)), bodyMat);
    headBox.position.y = 0.24;
    headBox.castShadow = true;
    head.add(headBox);

    const visor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.5, 0.24, 0.08)), visorMat);
    visor.position.set(0, 0.26, 0.25);
    head.add(visor);

    const eyeGeo = this.trackGeo(new THREE.SphereGeometry(0.062, 10, 8));
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.12, 0.26, 0.29);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.12, 0.26, 0.29);
    head.add(eyeL, eyeR);

    const stem = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.025, 0.03, 0.24, 6)), footMat);
    stem.position.set(0, 0.58, 0);
    head.add(stem);

    const antennaTip = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.085, 10, 8)), goldMat);
    antennaTip.position.set(0, 0.72, 0);
    head.add(antennaTip);

    bodyPivot.add(head);

    // Cánh tay trái & phải
    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.46, 0.18));
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.44, 0.98, 0);
    const laMesh = new THREE.Mesh(armGeo, accentMat);
    laMesh.position.y = -0.2;
    laMesh.castShadow = true;
    leftArm.add(laMesh);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.44, 0.98, 0);
    const raMesh = new THREE.Mesh(armGeo, accentMat);
    raMesh.position.y = -0.2;
    raMesh.castShadow = true;
    rightArm.add(raMesh);
    bodyPivot.add(leftArm, rightArm);

    // Chân trái & phải
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.19, 0.34, 0.2));
    const shoeGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.14, 0.3));

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.18, 0.46, 0);
    const llMesh = new THREE.Mesh(legGeo, accentMat);
    llMesh.position.y = -0.17;
    const lsMesh = new THREE.Mesh(shoeGeo, footMat);
    lsMesh.position.set(0, -0.39, 0.04);
    leftLeg.add(llMesh, lsMesh);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.18, 0.46, 0);
    const rlMesh = new THREE.Mesh(legGeo, accentMat);
    rlMesh.position.y = -0.17;
    const rsMesh = new THREE.Mesh(shoeGeo, footMat);
    rsMesh.position.set(0, -0.39, 0.04);
    rightLeg.add(rlMesh, rsMesh);

    bodyPivot.add(leftLeg, rightLeg);

    // Đĩa bóng tiếp đất chiếu thẳng xuống nền bên dưới robot
    const shadowDisc = new THREE.Mesh(
      this.trackGeo(new THREE.CircleGeometry(0.68, 20)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.72,
        })
      )
    );
    shadowDisc.rotation.x = -Math.PI / 2;

    return {
      root,
      bodyPivot,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      antennaTip,
      bodyMat,
      shadowDisc,
    };
  }

  /** Dựng Drone bóng tối tổ hợp 7 bộ phận + vòng cảnh báo mặt đất */
  private buildDrone(archetype: string): DroneRig {
    const root = new THREE.Group();

    const hullColor = archetype === 'dasher' ? 0x3b1b3a : 0x2a1f42;
    const ringColor = archetype === 'dasher' ? 0xff7b54 : 0x7349a8;

    const hullMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: hullColor,
        roughness: 0.35,
        metalness: 0.55,
        flatShading: true,
      })
    );
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: ringColor,
        roughness: 0.3,
        metalness: 0.6,
      })
    );
    const eyeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff4d6d,
        emissive: 0xff2a55,
        emissiveIntensity: 1.4,
        roughness: 0.15,
      })
    );

    const core = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.56, 0)), hullMat);
    core.castShadow = true;
    root.add(core);

    const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.84, 0.075, 8, 20)), ringMat);
    ring.rotation.x = Math.PI / 2;
    root.add(ring);

    const eye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), eyeMat);
    eye.position.set(0, 0.02, 0.44);
    root.add(eye);

    // Cánh ổn định 2 bên
    const finGeo = this.trackGeo(new THREE.BoxGeometry(0.45, 0.1, 0.24));
    const finL = new THREE.Mesh(finGeo, ringMat);
    finL.position.set(-0.68, 0.12, 0);
    finL.rotation.z = 0.25;
    const finR = new THREE.Mesh(finGeo, ringMat);
    finR.position.set(0.68, 0.12, 0);
    finR.rotation.z = -0.25;
    root.add(finL, finR);

    // Vòng cảnh báo đỏ dưới chân drone (sáng rực khi Dasher chuẩn bị lao)
    const telegraphMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff5a6e,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const telegraphRing = new THREE.Mesh(
      this.trackGeo(new THREE.RingGeometry(0.55, 0.85, 20)),
      telegraphMat
    );
    telegraphRing.rotation.x = -Math.PI / 2;
    telegraphRing.position.y = -0.82;
    root.add(telegraphRing);

    return { root, ring, eye, eyeMat, telegraphRing, telegraphMat };
  }

  /** Dựng Cổng dịch chuyển về nhà trên Đảo 3 */
  private buildPortal(x: number, y: number, z: number): PortalRig {
    const root = new THREE.Group();
    root.position.set(x, y, z);
    root.rotation.y = -Math.PI / 2; // Hướng mặt cổng về phía trung tâm Đảo 3

    const stoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf7eefb,
        roughness: 0.62,
        metalness: 0.15,
        flatShading: true,
      })
    );
    const runeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd778,
        emissive: 0xe6a832,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.6,
      })
    );

    const dais = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.6, 3.0, 0.36, 8)), stoneMat);
    dais.position.y = 0.18;
    dais.receiveShadow = true;
    root.add(dais);

    const outerRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(2.15, 0.28, 8, 24)), stoneMat);
    outerRing.position.y = 2.6;
    outerRing.castShadow = true;
    root.add(outerRing);

    const innerRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(1.78, 0.1, 8, 28)), runeMat);
    innerRing.position.y = 2.6;
    root.add(innerRing);

    const vortexMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x62f5ff,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const vortex = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(1.7, 24)), vortexMat);
    vortex.position.y = 2.6;
    root.add(vortex);

    const beamMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7df7ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const beam = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.95, 1.45, 22, 12, 1, true)), beamMat);
    beam.position.y = 11.2;
    root.add(beam);

    const pointLight = new THREE.PointLight(0x69f0ff, 0.6, 16, 1.5);
    pointLight.position.set(0, 2.6, 0);
    root.add(pointLight);

    return { root, outerRing, innerRing, vortex, vortexMat, beam, beamMat, pointLight };
  }

  /** Dùng InstancedMesh cho toàn bộ 12 tinh thể năng lượng */
  private buildCrystalInstances(count: number): THREE.InstancedMesh {
    const geo = this.trackGeo(new THREE.OctahedronGeometry(0.55, 0));
    geo.scale(0.82, 1.38, 0.82);

    const mat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x6bf0ff,
        emissive: 0x26c6da,
        emissiveIntensity: 0.55,
        roughness: 0.14,
        metalness: 0.2,
        clearcoat: 1.0,
        flatShading: true,
      })
    );

    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.frustumCulled = false;
    inst.castShadow = !this.isSoftwareGl;

    const palette = [0x6bf0ff, 0xffe074, 0xd8a8ff];
    for (let i = 0; i < count; i++) {
      _color.setHex(palette[i % palette.length]);
      inst.setColorAt(i, _color);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.scene.add(inst);
    return inst;
  }

  /** Hạt lấp lánh xoay quanh từng tinh thể (InstancedMesh) */
  private buildSparkleInstances(count: number): THREE.InstancedMesh {
    const geo = this.trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff7c2,
        transparent: true,
        opacity: 0.92,
      })
    );
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.frustumCulled = false;
    this.scene.add(inst);
    return inst;
  }

  /** Dùng InstancedMesh cho 110 cụm mây pastel trôi nhẹ quanh các đảo */
  private buildCloudInstances(): THREE.InstancedMesh {
    const geo = this.trackGeo(new THREE.IcosahedronGeometry(1.0, 1));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.94,
        metalness: 0.0,
        flatShading: true,
      })
    );

    const clusters = 24;
    const puffsPerCluster = 4;
    const total = clusters * puffsPerCluster;
    const inst = new THREE.InstancedMesh(geo, mat, total);
    inst.frustumCulled = false;

    let seed = 4201;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const tints = [0xffffff, 0xfff6ea, 0xf2ecff, 0xe8f6ff];
    let idx = 0;
    for (let c = 0; c < clusters; c++) {
      const cx = -55 + rand() * 145;
      const cy = c < 10 ? -10 - rand() * 14 : 11 + rand() * 20;
      const cz = -78 + rand() * 115;
      const speed = 0.55 + rand() * 0.95;
      const baseScale = 2.0 + rand() * 2.4;

      for (let p = 0; p < puffsPerCluster; p++) {
        const ox = (p - 1.5) * baseScale * 0.65 + (rand() - 0.5) * 0.8;
        const oy = (rand() - 0.3) * baseScale * 0.3;
        const oz = (rand() - 0.5) * baseScale * 0.6;
        const s = baseScale * (0.68 + rand() * 0.45);
        this.cloudData.push({
          baseX: cx + ox,
          baseY: cy + oy,
          baseZ: cz + oz,
          scaleX: s * 1.25,
          scaleY: s * 0.68,
          scaleZ: s * 0.95,
          speed,
          phase: rand() * Math.PI * 2,
        });
        _color.setHex(tints[(c + p) % tints.length]);
        inst.setColorAt(idx, _color);
        idx++;
      }
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.scene.add(inst);
    return inst;
  }

  /** Pool hạt zero-GC cho hiệu ứng nhảy, double jump, nổ tinh thể và va chạm */
  private buildParticlePool(capacity: number): THREE.InstancedMesh {
    const geo = this.trackGeo(new THREE.OctahedronGeometry(0.18, 0));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      })
    );
    const inst = new THREE.InstancedMesh(geo, mat, capacity);
    inst.frustumCulled = false;

    for (let i = 0; i < capacity; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.5,
        size: 0.1,
        r: 1,
        g: 1,
        b: 1,
        gravity: -8,
      });
      _obj.position.set(0, -999, 0);
      _obj.scale.setScalar(0);
      _obj.updateMatrix();
      inst.setMatrixAt(i, _obj.matrix);
      inst.setColorAt(i, _color.setHex(0xffffff));
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.scene.add(inst);
    return inst;
  }

  public emitBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speed = 4.5,
    upward = 3.2,
    size = 1.0,
    gravity = -10
  ): void {
    _color.setHex(hexColor);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;

      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = upward * (0.4 + Math.random() * 0.85);
      p.vz = Math.sin(ang) * spd;
      p.age = 0;
      p.maxAge = 0.36 + Math.random() * 0.34;
      p.size = size * (0.65 + Math.random() * 0.7);
      p.r = _color.r;
      p.g = _color.g;
      p.b = _color.b;
      p.gravity = gravity;
    }
  }

  /** Chuyển StepEvent thành hiệu ứng nổ hạt sáng đồng bộ */
  public handleEvents(events: StepEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'jump' && ev.x !== undefined) {
        this.emitBurst(ev.x, (ev.y ?? 0) + 0.1, ev.z ?? 0, 7, 0xffffff, 2.8, 1.4, 0.85, -4);
      } else if (ev.type === 'double_jump' && ev.x !== undefined) {
        this.emitBurst(ev.x, (ev.y ?? 0) + 0.25, ev.z ?? 0, 14, 0x6bf0ff, 4.4, 1.6, 1.05, -2);
      } else if (ev.type === 'land' && ev.x !== undefined) {
        this.emitBurst(ev.x, (ev.y ?? 0) + 0.08, ev.z ?? 0, 6, 0xfff1d0, 2.6, 1.0, 0.75, -6);
      } else if (ev.type === 'crystal' && ev.x !== undefined) {
        this.emitBurst(ev.x, ev.y ?? 1, ev.z ?? 0, 22, 0x6bf0ff, 6.2, 4.6, 1.25, -9);
        this.emitBurst(ev.x, ev.y ?? 1, ev.z ?? 0, 10, 0xffe478, 4.4, 5.4, 1.0, -7);
      } else if (ev.type === 'checkpoint' && ev.x !== undefined) {
        this.emitBurst(ev.x, (ev.y ?? 0) + 0.4, ev.z ?? 0, 18, 0x7ff5d4, 4.2, 5.2, 1.1, -6);
      } else if (ev.type === 'portal_unlock' && ev.x !== undefined) {
        this.emitBurst(ev.x, ev.y ?? 4, ev.z ?? 0, 28, 0x70f8ff, 7.5, 6.5, 1.4, -4);
      } else if (ev.type === 'drone_hit' && ev.x !== undefined) {
        this.emitBurst(ev.x, ev.y ?? 1, ev.z ?? 0, 20, 0xff5a76, 6.8, 4.5, 1.2, -11);
      }
    }
  }

  public syncFromWorld(world: GameWorldState, dt: number, snapCamera = false): void {
    const t = world.elapsed;

    // 1. Đồng bộ vị trí các bệ nhảy di động
    for (let i = 0; i < world.platforms.length; i++) {
      const p = world.platforms[i];
      if (!p.moving) continue;
      const mesh = this.movingMeshes.get(p.id);
      if (mesh) {
        mesh.position.set(p.currX, p.currTopY, p.currZ);
      }
    }

    // 2. Đồng bộ nhân vật robot, hoạt ảnh đi/nhảy & squash-stretch
    const pl = world.player;
    this.robot.root.position.set(pl.x, pl.y, pl.z);
    this.robot.root.rotation.y = pl.yaw;
    this.robot.bodyPivot.scale.set(pl.squashX, pl.squashY, pl.squashZ);

    const speed = Math.hypot(pl.vx, pl.vz);
    if (pl.grounded && speed > 0.25) {
      const swing = Math.sin(pl.walkCycle * 1.4) * Math.min(1, speed / 7) * 0.65;
      this.robot.leftLeg.rotation.x = swing;
      this.robot.rightLeg.rotation.x = -swing;
      this.robot.leftArm.rotation.x = -swing * 0.85;
      this.robot.rightArm.rotation.x = swing * 0.85;
      this.robot.bodyPivot.position.y = Math.abs(Math.sin(pl.walkCycle * 1.4)) * 0.08;
    } else if (!pl.grounded) {
      this.robot.leftLeg.rotation.x = -0.35;
      this.robot.rightLeg.rotation.x = 0.32;
      this.robot.leftArm.rotation.x = -0.75;
      this.robot.rightArm.rotation.x = -0.75;
      this.robot.bodyPivot.position.y = 0;
    } else {
      const idleBob = Math.sin(t * 2.8) * 0.035;
      this.robot.leftLeg.rotation.x *= 0.82;
      this.robot.rightLeg.rotation.x *= 0.82;
      this.robot.leftArm.rotation.x *= 0.82;
      this.robot.rightArm.rotation.x *= 0.82;
      this.robot.bodyPivot.position.y = idleBob;
    }
    this.robot.head.rotation.z = Math.sin(t * 2.4) * 0.04;
    this.robot.antennaTip.position.y = 0.72 + Math.sin(t * 6.0) * 0.025;

    // Hiệu ứng chớp đỏ khi trúng drone / nhấp nháy bất tử
    if (pl.hitFlashTimer > 0) {
      this.robot.bodyMat.emissive.setHex(0xff3b5c);
      this.robot.bodyMat.emissiveIntensity = 0.9;
    } else {
      this.robot.bodyMat.emissive.setHex(0x000000);
      this.robot.bodyMat.emissiveIntensity = 0;
    }
    this.robot.root.visible =
      pl.invulnTimer <= 0 || Math.floor(pl.invulnTimer * 16) % 2 === 0;

    // Bóng tiếp đất theo độ cao trên mặt đảo
    const supportY = sampleSupportHeightBelow(pl.x, pl.y, pl.z, world.platforms);
    if (supportY !== null) {
      const hAbove = Math.max(0, pl.y - supportY);
      const scale = Math.max(0.35, 1 - hAbove * 0.14);
      this.robot.shadowDisc.visible = true;
      this.robot.shadowDisc.position.set(pl.x, supportY + 0.025, pl.z);
      this.robot.shadowDisc.scale.setScalar(scale);
    } else {
      this.robot.shadowDisc.visible = false;
    }

    // 3. Cập nhật Checkpoint sáng lên khi kích hoạt
    for (let i = 0; i < this.checkpointBeacons.length; i++) {
      const active = i <= world.activeCheckpointId;
      const b = this.checkpointBeacons[i];
      b.mat.color.setHex(active ? 0x5ce1e6 : 0xb8a8d8);
      b.mat.emissive.setHex(active ? 0x26c6da : 0x4b3f6b);
      b.mat.emissiveIntensity = active ? 0.85 + Math.sin(t * 4) * 0.25 : 0.2;
    }

    // 4. Cập nhật 12 tinh thể + 48 hạt lấp lánh (InstancedMesh)
    let sparkIdx = 0;
    for (let i = 0; i < world.crystals.length; i++) {
      const c = world.crystals[i];
      if (c.collected) {
        _obj.position.set(0, -999, 0);
        _obj.scale.setScalar(0);
        _obj.updateMatrix();
        this.crystalInstanced.setMatrixAt(i, _obj.matrix);
        for (let s = 0; s < 4; s++) {
          this.sparkleInstanced.setMatrixAt(sparkIdx++, _obj.matrix);
        }
      } else {
        const bobY = c.y + Math.sin(t * 2.6 + c.phase) * 0.22;
        _obj.position.set(c.x, bobY, c.z);
        _obj.rotation.set(Math.sin(t * 1.4 + c.phase) * 0.18, t * 1.9 + c.phase, 0);
        _obj.scale.setScalar(1.0);
        _obj.updateMatrix();
        this.crystalInstanced.setMatrixAt(i, _obj.matrix);

        for (let s = 0; s < 4; s++) {
          const ang = t * 2.4 + c.phase + (s * Math.PI) / 2;
          const rad = 0.82 + Math.sin(t * 3.5 + s) * 0.12;
          _obj.position.set(
            c.x + Math.cos(ang) * rad,
            bobY + Math.sin(t * 3.2 + s * 1.7) * 0.42,
            c.z + Math.sin(ang) * rad
          );
          _obj.rotation.set(t * 2, ang, 0);
          _obj.scale.setScalar(0.75 + 0.35 * Math.sin(t * 5 + s));
          _obj.updateMatrix();
          this.sparkleInstanced.setMatrixAt(sparkIdx++, _obj.matrix);
        }
      }
    }
    this.crystalInstanced.instanceMatrix.needsUpdate = true;
    this.sparkleInstanced.instanceMatrix.needsUpdate = true;

    // 5. Cập nhật 4 Drone tuần tra
    for (let i = 0; i < world.drones.length; i++) {
      const d = world.drones[i];
      const rig = this.droneRigs[i];
      rig.root.position.set(d.x, d.y, d.z);
      if (Math.hypot(d.vx, d.vz) > 0.1) {
        rig.root.rotation.y = Math.atan2(d.vx, d.vz);
      }
      rig.ring.rotation.z = t * 3.6 + d.phase;
      const tg = d.telegraphIntensity;
      rig.eyeMat.emissiveIntensity = 1.3 + tg * 2.4;
      rig.telegraphMat.opacity = 0.24 + tg * 0.65;
      rig.telegraphRing.scale.setScalar(1 + tg * 0.75);
    }

    // 6. Cập nhật Cổng dịch chuyển về nhà
    this.portal.innerRing.rotation.z = t * (world.portalUnlocked ? 2.4 : 0.45);
    if (world.portalUnlocked) {
      this.portal.vortexMat.opacity = 0.55 + Math.sin(t * 4.5) * 0.15;
      this.portal.beamMat.opacity = 0.24 + Math.sin(t * 3.2) * 0.08;
      this.portal.pointLight.intensity = 2.4 + Math.sin(t * 5) * 0.5;
    } else {
      this.portal.vortexMat.opacity = 0.08;
      this.portal.beamMat.opacity = 0;
      this.portal.pointLight.intensity = 0.35;
    }

    // 7. Cập nhật 110 cụm mây pastel trôi nhẹ (InstancedMesh)
    for (let i = 0; i < this.cloudData.length; i++) {
      const c = this.cloudData[i];
      const driftX = ((c.baseX + t * c.speed + 65) % 160) - 65;
      const driftY = c.baseY + Math.sin(t * 0.45 + c.phase) * 0.4;
      _obj.position.set(driftX, driftY, c.baseZ);
      _obj.rotation.set(0, 0, 0);
      _obj.scale.set(c.scaleX, c.scaleY, c.scaleZ);
      _obj.updateMatrix();
      this.cloudInstanced.setMatrixAt(i, _obj.matrix);
    }
    this.cloudInstanced.instanceMatrix.needsUpdate = true;

    // 8. Cập nhật pool hạt hiệu ứng (InstancedMesh)
    let anyParticleDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticleDirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        _obj.position.set(0, -999, 0);
        _obj.scale.setScalar(0);
        _obj.updateMatrix();
        this.particleInstanced.setMatrixAt(i, _obj.matrix);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const life = 1 - p.age / p.maxAge;
      _obj.position.set(p.x, p.y, p.z);
      _obj.rotation.set(p.age * 7, p.age * 5, 0);
      _obj.scale.setScalar(p.size * life);
      _obj.updateMatrix();
      this.particleInstanced.setMatrixAt(i, _obj.matrix);
      _color.setRGB(p.r, p.g, p.b);
      this.particleInstanced.setColorAt(i, _color);
    }
    if (anyParticleDirty) {
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor) {
        this.particleInstanced.instanceColor.needsUpdate = true;
      }
    }

    // 9. Camera: bay toàn cảnh đẹp mắt khi ở Title, hoặc bám mượt góc nhìn thứ ba khi đang chơi
    if (world.phase === 'title') {
      const orbitAng = t * 0.14 + 0.48;
      _camGoal.set(
        6 + Math.cos(orbitAng) * 26,
        13.5 + Math.sin(t * 0.35) * 1.2,
        -10 + Math.sin(orbitAng) * 26
      );
      _camLook.set(8, 2.2, -18);
      if (snapCamera) {
        this.camera.position.copy(_camGoal);
        _camCurrentLook.copy(_camLook);
      } else {
        const a = 1 - Math.exp(-3.5 * dt);
        this.camera.position.lerp(_camGoal, a);
        _camCurrentLook.lerp(_camLook, a);
      }
      this.camera.lookAt(_camCurrentLook);
    } else {
      const cam = world.camera;
      const horiz = Math.cos(cam.pitch) * cam.distance;
      const vert = Math.sin(cam.pitch) * cam.distance;
      const targetY = pl.y + 1.45;

      const desiredX = pl.x + Math.sin(cam.yaw) * horiz;
      let desiredY = targetY + vert;
      const desiredZ = pl.z + Math.cos(cam.yaw) * horiz;

      // Ngăn camera chui xuống dưới mặt đảo hoặc bệ đỡ
      const camGroundY = sampleSupportHeightBelow(desiredX, pl.y + 4.5, desiredZ, world.platforms);
      if (camGroundY !== null) {
        desiredY = Math.max(desiredY, camGroundY + 0.85);
      }

      _camGoal.set(desiredX, desiredY, desiredZ);
      _camLook.set(pl.x, targetY, pl.z);

      if (snapCamera) {
        this.camera.position.copy(_camGoal);
        _camCurrentLook.copy(_camLook);
      } else {
        const followAlpha = 1 - Math.exp(-10.5 * dt);
        this.camera.position.lerp(_camGoal, followAlpha);
        _camCurrentLook.lerp(_camLook, 1 - Math.exp(-14 * dt));
      }

      // Rung camera theo bình phương trauma khi va chạm
      if (cam.trauma > 0.001) {
        const shake = cam.trauma * cam.trauma * 0.45;
        this.camera.position.x += (Math.random() - 0.5) * shake;
        this.camera.position.y += (Math.random() - 0.5) * shake;
      }
      this.camera.lookAt(_camCurrentLook);
    }
  }

  public render(): void {
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
  }

  public resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
  }

  public dispose(): void {
    this.disposableGeos.forEach((g) => g.dispose());
    this.disposableMats.forEach((m) => m.dispose());
    this.bumpTex.dispose();
    this.shadowTex.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
