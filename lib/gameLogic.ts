/**
 * Lõi vật lý, bản đồ, tinh thể, drone tuần tra và trạng thái game "Hòn Đảo Bay".
 * Tách hoàn toàn khỏi React / DOM / Three.js để kiểm thử tự động nhanh và chính xác.
 */

export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'defeat';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlatformDef {
  id: string;
  shape: 'cylinder' | 'box';
  /** Tâm mặt trên (top center) */
  x: number;
  topY: number;
  z: number;
  /** Cho hình hộp: nửa chiều rộng / sâu; cho hình trụ: radius */
  halfW: number;
  halfD: number;
  radius: number;
  thickness: number;
  islandIndex: number;
  moving?: {
    start: Vec3;
    end: Vec3;
    speed: number;
    phase: number;
  };
}

export interface PlatformState extends PlatformDef {
  currX: number;
  currTopY: number;
  currZ: number;
  deltaX: number;
  deltaY: number;
  deltaZ: number;
}

export interface CrystalState {
  id: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  phase: number;
}

export interface CheckpointDef {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export type DroneArchetype = 'sweeper' | 'orbiter' | 'figure8' | 'dasher';

export interface DroneState {
  id: number;
  archetype: DroneArchetype;
  anchor: Vec3;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  phase: number;
  speed: number;
  ampX: number;
  ampZ: number;
  /** Trạng thái cho drone 'dasher' có cảnh báo trước khi lao */
  dashState: 'patrol' | 'telegraph' | 'dash' | 'recover';
  dashTimer: number;
  dashDirX: number;
  dashDirZ: number;
  dashProgress: number;
  telegraphIntensity: number;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  radius: number;
  height: number;
  grounded: boolean;
  groundPlatformId: string | null;
  jumpsRemaining: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  invulnTimer: number;
  hitFlashTimer: number;
  squashX: number;
  squashY: number;
  squashZ: number;
  walkCycle: number;
}

export interface CameraRigState {
  yaw: number;
  pitch: number;
  distance: number;
  targetDistance: number;
  trauma: number;
}

export interface InputFrame {
  forward: number; // -1..1 (W = +1, S = -1)
  right: number; // -1..1 (D = +1, A = -1)
  jumpJustPressed: boolean;
  jumpHeld: boolean;
}

export interface StepEvent {
  type:
    | 'jump'
    | 'double_jump'
    | 'land'
    | 'crystal'
    | 'portal_unlock'
    | 'checkpoint'
    | 'drone_telegraph'
    | 'drone_hit'
    | 'fall'
    | 'victory'
    | 'defeat';
  x?: number;
  y?: number;
  z?: number;
  collected?: number;
  remaining?: number;
  checkpointName?: string;
}

export interface GameWorldState {
  phase: GamePhase;
  elapsed: number;
  runTime: number;
  lives: number;
  maxLives: number;
  crystalsCollected: number;
  totalCrystals: number;
  portalUnlocked: boolean;
  activeCheckpointId: number;
  hitstopTimer: number;
  highestIslandReached: number;
  platforms: PlatformState[];
  crystals: CrystalState[];
  checkpoints: CheckpointDef[];
  drones: DroneState[];
  portal: { x: number; y: number; z: number; radius: number };
  player: PlayerState;
  camera: CameraRigState;
  fallYThreshold: number;
}

export const PHYSICS = {
  GRAVITY: -26.0,
  MOVE_SPEED: 8.2,
  GROUND_ACCEL: 24.0,
  AIR_ACCEL: 11.5,
  GROUND_FRICTION: 16.0,
  AIR_FRICTION: 3.5,
  JUMP_VELOCITY: 10.8,
  DOUBLE_JUMP_VELOCITY: 10.0,
  JUMP_CUT_MULTIPLIER: 0.48,
  COYOTE_TIME: 0.12,
  JUMP_BUFFER_TIME: 0.13,
  PLAYER_RADIUS: 0.48,
  PLAYER_HEIGHT: 1.55,
  CRYSTAL_PICKUP_RADIUS: 1.35,
  INVULN_DURATION: 1.6,
  KNOCKBACK_H: 9.2,
  KNOCKBACK_V: 7.4,
  CAMERA_MIN_DIST: 4.0,
  CAMERA_MAX_DIST: 12.0,
  CAMERA_MIN_PITCH: 0.1,
  CAMERA_MAX_PITCH: 1.05,
  MAX_DT: 0.05,
  FALL_Y: -12.0,
} as const;

export function createLevelPlatforms(): PlatformState[] {
  const defs: PlatformDef[] = [
    // Đảo 1: Đảo Bình Minh (hình tròn/đa giác đều)
    {
      id: 'island-1',
      shape: 'cylinder',
      x: 0,
      topY: 0,
      z: 0,
      halfW: 11,
      halfD: 11,
      radius: 11.2,
      thickness: 3.2,
      islandIndex: 1,
    },
    // Bậc đá nhỏ trên Đảo 1 (dẫn lên tinh thể #3)
    {
      id: 'island-1-step',
      shape: 'box',
      x: 5.5,
      topY: 1.1,
      z: -1.2,
      halfW: 2.3,
      halfD: 2.3,
      radius: 0,
      thickness: 1.3,
      islandIndex: 1,
    },
    // Cầu gỗ nối Đảo 1 -> Đảo 2
    {
      id: 'bridge-1-2',
      shape: 'box',
      x: 0,
      topY: 0.05,
      z: -16.2,
      halfW: 2.1,
      halfD: 6.4,
      radius: 0,
      thickness: 0.45,
      islandIndex: 1,
    },
    // Bậc nối cuối cầu lên Đảo 2
    {
      id: 'bridge-step-2',
      shape: 'box',
      x: 0,
      topY: 0.65,
      z: -22.4,
      halfW: 2.3,
      halfD: 1.3,
      radius: 0,
      thickness: 0.85,
      islandIndex: 2,
    },
    // Đảo 2: Đảo Oải Hương (chữ nhật bo vát)
    {
      id: 'island-2',
      shape: 'box',
      x: 0,
      topY: 1.2,
      z: -32.2,
      halfW: 10.2,
      halfD: 9.0,
      radius: 0,
      thickness: 3.4,
      islandIndex: 2,
    },
    // Bệ trung tâm Đảo 2
    {
      id: 'island-2-gazebo',
      shape: 'box',
      x: 0,
      topY: 2.55,
      z: -33.2,
      halfW: 3.6,
      halfD: 3.6,
      radius: 0,
      thickness: 1.5,
      islandIndex: 2,
    },
    // Bệ đá cánh tây Đảo 2
    {
      id: 'island-2-west',
      shape: 'box',
      x: -7.2,
      topY: 2.25,
      z: -33.2,
      halfW: 1.85,
      halfD: 1.85,
      radius: 0,
      thickness: 1.25,
      islandIndex: 2,
    },
    // Bệ nhảy di động A (Đảo 2 -> Đảo 3)
    {
      id: 'moving-a',
      shape: 'box',
      x: 14.8,
      topY: 2.0,
      z: -32.0,
      halfW: 2.25,
      halfD: 2.25,
      radius: 0,
      thickness: 0.8,
      islandIndex: 2,
      moving: {
        start: { x: 13.0, y: 1.75, z: -32.0 },
        end: { x: 17.4, y: 2.5, z: -32.0 },
        speed: 1.15,
        phase: 0,
      },
    },
    // Bệ nhảy di động B (Đảo 2 -> Đảo 3)
    {
      id: 'moving-b',
      shape: 'box',
      x: 21.8,
      topY: 3.0,
      z: -30.0,
      halfW: 2.25,
      halfD: 2.25,
      radius: 0,
      thickness: 0.8,
      islandIndex: 3,
      moving: {
        start: { x: 20.5, y: 2.65, z: -31.8 },
        end: { x: 23.4, y: 3.5, z: -28.0 },
        speed: 1.05,
        phase: Math.PI * 0.5,
      },
    },
    // Đảo 3: Đảo Hoàng Hôn (nơi đặt cổng dịch chuyển về nhà)
    {
      id: 'island-3',
      shape: 'box',
      x: 36.5,
      topY: 3.6,
      z: -28.0,
      halfW: 10.6,
      halfD: 10.6,
      radius: 0,
      thickness: 3.8,
      islandIndex: 3,
    },
    // Bệ mặt trời phía Bắc Đảo 3
    {
      id: 'island-3-north',
      shape: 'box',
      x: 36.2,
      topY: 4.95,
      z: -35.0,
      halfW: 3.1,
      halfD: 2.3,
      radius: 0,
      thickness: 1.5,
      islandIndex: 3,
    },
    // Bệ mặt trời phía Nam Đảo 3
    {
      id: 'island-3-south',
      shape: 'box',
      x: 36.2,
      topY: 4.95,
      z: -21.0,
      halfW: 3.1,
      halfD: 2.3,
      radius: 0,
      thickness: 1.5,
      islandIndex: 3,
    },
  ];

  return defs.map((d) => ({
    ...d,
    currX: d.x,
    currTopY: d.topY,
    currZ: d.z,
    deltaX: 0,
    deltaY: 0,
    deltaZ: 0,
  }));
}

export function createCrystals(): CrystalState[] {
  const coords: [number, number, number][] = [
    // Đảo 1 (4 tinh thể)
    [0.0, 1.05, 0.2],
    [-5.4, 1.05, -2.4],
    [5.5, 2.15, -1.2],
    [0.0, 1.05, -8.5],
    // Đảo 2 (4 tinh thể)
    [0.0, 2.25, -27.8],
    [-7.2, 3.3, -33.2],
    [0.0, 3.6, -33.2],
    [7.6, 2.25, -32.0],
    // Đảo 3 (4 tinh thể)
    [31.2, 4.65, -28.0],
    [36.2, 6.0, -35.0],
    [36.2, 6.0, -21.0],
    [40.4, 4.65, -28.0],
  ];

  return coords.map(([x, y, z], idx) => ({
    id: idx,
    x,
    y,
    z,
    collected: false,
    phase: idx * 0.65,
  }));
}

export function createCheckpoints(): CheckpointDef[] {
  return [
    { id: 0, name: 'Đảo Bình Minh', x: 0, y: 0, z: 5.8, radius: 2.2 },
    { id: 1, name: 'Đảo Oải Hương', x: 0, y: 1.2, z: -25.0, radius: 2.3 },
    { id: 2, name: 'Đảo Hoàng Hôn', x: 28.4, y: 3.6, z: -28.0, radius: 2.3 },
  ];
}

export function createDrones(): DroneState[] {
  return [
    // Drone 1: Tuần tra ngang đầu cầu Đảo 2 (Sweeper)
    {
      id: 0,
      archetype: 'sweeper',
      anchor: { x: 0, y: 2.15, z: -27.8 },
      x: Math.sin(0.2) * 5.4,
      y: 2.15 + Math.sin(0.2) * 0.16,
      z: -27.8,
      vx: 0,
      vz: 0,
      radius: 0.72,
      phase: 0.2,
      speed: 1.35,
      ampX: 5.4,
      ampZ: 0,
      dashState: 'patrol',
      dashTimer: 0,
      dashDirX: 0,
      dashDirZ: 1,
      dashProgress: 0,
      telegraphIntensity: 0,
    },
    // Drone 2: Bay quỹ đạo elip quanh bệ trung tâm Đảo 2 (Orbiter)
    {
      id: 1,
      archetype: 'orbiter',
      anchor: { x: 0, y: 3.5, z: -33.2 },
      x: Math.cos(1.4) * 5.1,
      y: 3.5 + Math.sin(1.4) * 0.18,
      z: -33.2 + Math.sin(1.4) * 4.5,
      vx: 0,
      vz: 0,
      radius: 0.72,
      phase: 1.4,
      speed: 1.15,
      ampX: 5.1,
      ampZ: 4.5,
      dashState: 'patrol',
      dashTimer: 0,
      dashDirX: 0,
      dashDirZ: 1,
      dashProgress: 0,
      telegraphIntensity: 0,
    },
    // Drone 3: Bay hình số 8 giữa sân Đảo 3 (Figure-8 Sentinel)
    {
      id: 2,
      archetype: 'figure8',
      anchor: { x: 35.0, y: 4.6, z: -28.0 },
      x: 35.0,
      y: 4.6 + 0.18,
      z: -28.0,
      vx: 0,
      vz: 0,
      radius: 0.75,
      phase: 0.0,
      speed: 0.95,
      ampX: 3.8,
      ampZ: 5.4,
      dashState: 'patrol',
      dashTimer: 0,
      dashDirX: 0,
      dashDirZ: 1,
      dashProgress: 0,
      telegraphIntensity: 0,
    },
    // Drone 4: Drone cảnh báo & lao thẳng bảo vệ Cổng Về Nhà Đảo 3 (Telegraphed Dasher)
    {
      id: 3,
      archetype: 'dasher',
      anchor: { x: 39.8, y: 4.6, z: -28.0 },
      x: 39.8,
      y: 4.6,
      z: -28.0 + Math.sin(0.6) * 5.0,
      vx: 0,
      vz: 0,
      radius: 0.75,
      phase: 0.6,
      speed: 1.1,
      ampX: 0,
      ampZ: 5.0,
      dashState: 'patrol',
      dashTimer: 0,
      dashDirX: 0,
      dashDirZ: -1,
      dashProgress: 0,
      telegraphIntensity: 0,
    },
  ];
}

export function createInitialWorld(autostart = false): GameWorldState {
  const checkpoints = createCheckpoints();
  const spawn = checkpoints[0];

  return {
    phase: autostart ? 'playing' : 'title',
    elapsed: 0,
    runTime: 0,
    lives: 3,
    maxLives: 3,
    crystalsCollected: 0,
    totalCrystals: 12,
    portalUnlocked: false,
    activeCheckpointId: 0,
    hitstopTimer: 0,
    highestIslandReached: 1,
    platforms: createLevelPlatforms(),
    crystals: createCrystals(),
    checkpoints,
    drones: createDrones(),
    portal: { x: 44.2, y: 3.6, z: -28.0, radius: 2.2 },
    player: {
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: Math.PI, // Quay mặt về phía -Z (hướng về cầu & Đảo 2)
      radius: PHYSICS.PLAYER_RADIUS,
      height: PHYSICS.PLAYER_HEIGHT,
      grounded: true,
      groundPlatformId: 'island-1',
      jumpsRemaining: 2,
      coyoteTimer: PHYSICS.COYOTE_TIME,
      jumpBufferTimer: 0,
      invulnTimer: 0,
      hitFlashTimer: 0,
      squashX: 1,
      squashY: 1,
      squashZ: 1,
      walkCycle: 0,
    },
    camera: {
      yaw: 0, // Phía sau lưng robot nhìn theo hướng -Z
      pitch: 0.36,
      distance: 8.2,
      targetDistance: 8.2,
      trauma: 0,
    },
    fallYThreshold: PHYSICS.FALL_Y,
  };
}

export function clampCameraZoom(currentTarget: number, wheelDeltaY: number): number {
  const next = currentTarget + Math.sign(wheelDeltaY) * 0.85;
  return Math.max(PHYSICS.CAMERA_MIN_DIST, Math.min(PHYSICS.CAMERA_MAX_DIST, next));
}

export function applyCameraLook(
  camera: CameraRigState,
  deltaX: number,
  deltaY: number,
  sensitivity = 0.0026
): void {
  camera.yaw -= deltaX * sensitivity;
  camera.pitch = Math.max(
    PHYSICS.CAMERA_MIN_PITCH,
    Math.min(PHYSICS.CAMERA_MAX_PITCH, camera.pitch + deltaY * sensitivity)
  );
}

/** Kiểm tra điểm (px, pz) với bán kính r có nằm trong phạm vi ngang của bệ p không */
export function isWithinPlatformFootprint(
  px: number,
  pz: number,
  playerRadius: number,
  p: PlatformState
): boolean {
  if (p.shape === 'cylinder') {
    const dx = px - p.currX;
    const dz = pz - p.currZ;
    const maxR = p.radius + playerRadius * 0.45;
    return dx * dx + dz * dz <= maxR * maxR;
  }
  const margin = playerRadius * 0.45;
  return (
    Math.abs(px - p.currX) <= p.halfW + margin &&
    Math.abs(pz - p.currZ) <= p.halfD + margin
  );
}

/** Trả về độ cao mặt trên gần nhất phía dưới điểm (x, y, z) để chiếu bóng tiếp đất */
export function sampleSupportHeightBelow(
  x: number,
  y: number,
  z: number,
  platforms: PlatformState[]
): number | null {
  let best: number | null = null;
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!isWithinPlatformFootprint(x, z, 0.25, p)) continue;
    if (p.currTopY <= y + 0.35 && (best === null || p.currTopY > best)) {
      best = p.currTopY;
    }
  }
  return best;
}

/** Góc xoay ngắn nhất giữa 2 góc radian */
export function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

export function updateMovingPlatforms(platforms: PlatformState[], elapsed: number): void {
  for (let i = 0; i < platforms.length; i++) {
    const p = platforms[i];
    if (!p.moving) {
      p.deltaX = 0;
      p.deltaY = 0;
      p.deltaZ = 0;
      continue;
    }
    const t = 0.5 - 0.5 * Math.cos(elapsed * p.moving.speed + p.moving.phase);
    const nextX = p.moving.start.x + (p.moving.end.x - p.moving.start.x) * t;
    const nextY = p.moving.start.y + (p.moving.end.y - p.moving.start.y) * t;
    const nextZ = p.moving.start.z + (p.moving.end.z - p.moving.start.z) * t;

    p.deltaX = nextX - p.currX;
    p.deltaY = nextY - p.currTopY;
    p.deltaZ = nextZ - p.currZ;

    p.currX = nextX;
    p.currTopY = nextY;
    p.currZ = nextZ;
  }
}

export function updateDrones(
  world: GameWorldState,
  dt: number,
  events: StepEvent[]
): void {
  const { drones, player, elapsed } = world;
  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    const prevX = d.x;
    const prevZ = d.z;

    if (d.archetype === 'sweeper') {
      d.x = d.anchor.x + Math.sin(elapsed * d.speed + d.phase) * d.ampX;
      d.z = d.anchor.z;
      d.y = d.anchor.y + Math.sin(elapsed * 2.8 + d.phase) * 0.16;
      d.telegraphIntensity = 0;
    } else if (d.archetype === 'orbiter') {
      const ang = elapsed * d.speed + d.phase;
      d.x = d.anchor.x + Math.cos(ang) * d.ampX;
      d.z = d.anchor.z + Math.sin(ang) * d.ampZ;
      d.y = d.anchor.y + Math.sin(elapsed * 3.1 + d.phase) * 0.18;
      d.telegraphIntensity = 0;
    } else if (d.archetype === 'figure8') {
      const ang = elapsed * d.speed + d.phase;
      d.x = d.anchor.x + Math.sin(ang) * d.ampX;
      d.z = d.anchor.z + Math.sin(ang * 2) * d.ampZ * 0.55;
      d.y = d.anchor.y + Math.cos(elapsed * 2.5 + d.phase) * 0.18;
      d.telegraphIntensity = 0;
    } else if (d.archetype === 'dasher') {
      // Hành vi có cảnh báo (telegraph) -> lao dọc đường tuần tra -> hồi chiêu
      if (d.dashState === 'patrol') {
        d.dashProgress += dt * d.speed;
        d.x = d.anchor.x;
        d.z = d.anchor.z + Math.sin(d.dashProgress + d.phase) * d.ampZ;
        d.y = d.anchor.y + Math.sin(elapsed * 3.2) * 0.15;
        d.telegraphIntensity = 0;

        const dx = player.x - d.x;
        const dz = player.z - d.z;
        const dy = Math.abs(player.y - (d.y - 0.9));
        if (dx * dx + dz * dz < 6.4 * 6.4 && dy < 2.2 && world.phase === 'playing') {
          d.dashState = 'telegraph';
          d.dashTimer = 0.5;
          const dist = Math.hypot(dx, dz) || 1;
          d.dashDirX = dx / dist;
          d.dashDirZ = dz / dist;
          events.push({ type: 'drone_telegraph', x: d.x, y: d.y, z: d.z });
        }
      } else if (d.dashState === 'telegraph') {
        d.dashTimer -= dt;
        d.telegraphIntensity = Math.min(1, 1 - d.dashTimer / 0.5);
        d.y = d.anchor.y + 0.25 + Math.sin(elapsed * 35) * 0.06;
        if (d.dashTimer <= 0) {
          d.dashState = 'dash';
          d.dashTimer = 0.48;
        }
      } else if (d.dashState === 'dash') {
        d.dashTimer -= dt;
        d.telegraphIntensity = 1;
        d.x = Math.max(
          d.anchor.x - 4.5,
          Math.min(d.anchor.x + 3.5, d.x + d.dashDirX * 10.5 * dt)
        );
        d.z = Math.max(
          d.anchor.z - d.ampZ,
          Math.min(d.anchor.z + d.ampZ, d.z + d.dashDirZ * 10.5 * dt)
        );
        if (d.dashTimer <= 0) {
          d.dashState = 'recover';
          d.dashTimer = 1.5;
        }
      } else {
        // Quay mượt về đường tuần tra
        d.dashTimer -= dt;
        d.telegraphIntensity = Math.max(0, d.telegraphIntensity - dt * 2.5);
        const lerpA = 1 - Math.exp(-3.2 * dt);
        d.x += (d.anchor.x - d.x) * lerpA;
        if (d.dashTimer <= 0) {
          d.dashState = 'patrol';
        }
      }
    }

    if (dt > 0.0001) {
      d.vx = (d.x - prevX) / dt;
      d.vz = (d.z - prevZ) / dt;
    }
  }
}

export function respawnAtCheckpoint(world: GameWorldState): void {
  const cp =
    world.checkpoints.find((c) => c.id === world.activeCheckpointId) ??
    world.checkpoints[0];
  const p = world.player;
  p.x = cp.x;
  p.y = cp.y + 0.2;
  p.z = cp.z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
  p.grounded = false;
  p.groundPlatformId = null;
  p.jumpsRemaining = 2;
  p.coyoteTimer = 0;
  p.jumpBufferTimer = 0;
  p.invulnTimer = PHYSICS.INVULN_DURATION;
  p.hitFlashTimer = 0.25;
  p.squashX = 1.15;
  p.squashY = 0.85;
  p.squashZ = 1.15;
}

/**
 * Bước mô phỏng vật lý và luật chơi trong 1 khung hình (dt đã được kẹp <= 0.05s).
 * Trả về danh sách StepEvent để tầng âm thanh & hiệu ứng hạt phát phản hồi đồng bộ.
 */
export function stepGameWorld(
  world: GameWorldState,
  input: InputFrame,
  rawDt: number
): StepEvent[] {
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.MAX_DT);
  const events: StepEvent[] = [];

  // Luôn làm dịu camera trauma theo thời gian thực
  world.camera.trauma = Math.max(0, world.camera.trauma - dt * 1.9);
  const zoomAlpha = 1 - Math.exp(-10 * dt);
  world.camera.distance += (world.camera.targetDistance - world.camera.distance) * zoomAlpha;

  if (world.phase === 'paused' || world.phase === 'victory' || world.phase === 'defeat') {
    return events;
  }

  // Ở màn hình tiêu đề: chỉ chạy mây, bệ di động, drone nền để cảnh nền sống động
  if (world.phase === 'title') {
    world.elapsed += dt;
    updateMovingPlatforms(world.platforms, world.elapsed);
    updateDrones(world, dt, events);
    return events;
  }

  // Hitstop khi va chạm mạnh (tạm dừng vật lý trong 45ms để tạo lực đấm/va chạm)
  if (world.hitstopTimer > 0) {
    world.hitstopTimer = Math.max(0, world.hitstopTimer - dt);
    return events;
  }

  world.elapsed += dt;
  world.runTime += dt;

  // 1. Cập nhật bệ di động & di chuyển nhân vật theo bệ đang đứng
  updateMovingPlatforms(world.platforms, world.elapsed);
  const player = world.player;

  if (player.grounded && player.groundPlatformId) {
    const plat = world.platforms.find((p) => p.id === player.groundPlatformId);
    if (plat) {
      player.x += plat.deltaX;
      player.y += plat.deltaY;
      player.z += plat.deltaZ;
    }
  }

  // 2. Cập nhật timer bất tử / chớp sáng / squash & stretch
  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  if (player.hitFlashTimer > 0) player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);

  const squashDecay = 1 - Math.exp(-14 * dt);
  player.squashX += (1 - player.squashX) * squashDecay;
  player.squashY += (1 - player.squashY) * squashDecay;
  player.squashZ += (1 - player.squashZ) * squashDecay;

  // 3. Xử lý hướng di chuyển theo góc nhìn camera trên mặt phẳng XZ
  const forwardX = -Math.sin(world.camera.yaw);
  const forwardZ = -Math.cos(world.camera.yaw);
  const rightX = Math.cos(world.camera.yaw);
  const rightZ = -Math.sin(world.camera.yaw);

  let wishX = forwardX * input.forward + rightX * input.right;
  let wishZ = forwardZ * input.forward + rightZ * input.right;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 0.001) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const accel = player.grounded ? PHYSICS.GROUND_ACCEL : PHYSICS.AIR_ACCEL;
  const friction = player.grounded ? PHYSICS.GROUND_FRICTION : PHYSICS.AIR_FRICTION;

  if (wishLen > 0.001) {
    const targetVx = wishX * PHYSICS.MOVE_SPEED;
    const targetVz = wishZ * PHYSICS.MOVE_SPEED;
    const blend = 1 - Math.exp(-accel * dt);
    player.vx += (targetVx - player.vx) * blend;
    player.vz += (targetVz - player.vz) * blend;

    // Nhân vật xoay mượt theo hướng di chuyển
    const targetYaw = Math.atan2(wishX, wishZ);
    const turnAlpha = 1 - Math.exp(-14 * dt);
    player.yaw += shortestAngleDelta(player.yaw, targetYaw) * turnAlpha;
  } else {
    const damp = Math.exp(-friction * dt);
    player.vx *= damp;
    player.vz *= damp;
    if (Math.hypot(player.vx, player.vz) < 0.04) {
      player.vx = 0;
      player.vz = 0;
    }
  }

  // 4. Coyote time, jump buffer & Double Jump
  if (player.grounded) {
    player.coyoteTimer = PHYSICS.COYOTE_TIME;
    player.jumpsRemaining = 2;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  if (input.jumpJustPressed) {
    player.jumpBufferTimer = PHYSICS.JUMP_BUFFER_TIME;
  } else {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  if (player.jumpBufferTimer > 0) {
    if (player.coyoteTimer > 0) {
      // Nhảy lần 1 từ mặt đất (hoặc trong thời gian coyote)
      player.vy = PHYSICS.JUMP_VELOCITY;
      player.grounded = false;
      player.groundPlatformId = null;
      player.coyoteTimer = 0;
      player.jumpBufferTimer = 0;
      player.jumpsRemaining = 1;
      player.squashX = 0.84;
      player.squashY = 1.22;
      player.squashZ = 0.84;
      events.push({ type: 'jump', x: player.x, y: player.y, z: player.z });
    } else if (player.jumpsRemaining > 0) {
      // Nhảy kép trên không (Double Jump)
      player.vy = PHYSICS.DOUBLE_JUMP_VELOCITY;
      player.jumpBufferTimer = 0;
      player.jumpsRemaining = 0;
      player.squashX = 0.78;
      player.squashY = 1.28;
      player.squashZ = 0.78;
      events.push({ type: 'double_jump', x: player.x, y: player.y, z: player.z });
    }
  }

  // Giảm độ cao nhảy lần 1 khi thả phím Space sớm (nhảy kép luôn giữ trọn lực đẩy)
  if (!input.jumpHeld && player.jumpsRemaining === 1 && player.vy > 4.2) {
    player.vy *= Math.pow(PHYSICS.JUMP_CUT_MULTIPLIER, dt * 12);
  }

  // 5. Trọng lực & tích phân vị trí + va chạm AABB/Cylinder với các đảo và bệ
  const prevY = player.y;
  const wasGrounded = player.grounded;

  player.vy += PHYSICS.GRAVITY * dt;
  if (player.vy < -28) player.vy = -28;

  player.x += player.vx * dt;
  player.z += player.vz * dt;
  player.y += player.vy * dt;

  // Xử lý va chạm tường cạnh (side push-out) với các khối cao hơn chân nhân vật
  for (let i = 0; i < world.platforms.length; i++) {
    const plat = world.platforms[i];
    const platBottom = plat.currTopY - plat.thickness;
    const playerTop = player.y + player.height;
    // Chỉ kiểm tra đẩy ngang nếu thân robot thực sự giao với thành bên (không phải đứng trên mặt)
    const strictlyBelowTop = prevY < plat.currTopY - 0.16 && player.y < plat.currTopY - 0.12;
    if (!strictlyBelowTop || playerTop <= platBottom + 0.08) continue;

    if (plat.shape === 'box') {
      const nearestX = Math.max(plat.currX - plat.halfW, Math.min(player.x, plat.currX + plat.halfW));
      const nearestZ = Math.max(plat.currZ - plat.halfD, Math.min(player.z, plat.currZ + plat.halfD));
      const dx = player.x - nearestX;
      const dz = player.z - nearestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < player.radius * player.radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const push = player.radius - dist;
          player.x += (dx / dist) * push;
          player.z += (dz / dist) * push;
        } else {
          // Trường hợp tâm nằm sâu bên trong hộp -> đẩy ra cạnh gần nhất
          const penX = plat.halfW - Math.abs(player.x - plat.currX);
          const penZ = plat.halfD - Math.abs(player.z - plat.currZ);
          if (penX < penZ) {
            player.x += player.x >= plat.currX ? penX + player.radius : -(penX + player.radius);
          } else {
            player.z += player.z >= plat.currZ ? penZ + player.radius : -(penZ + player.radius);
          }
        }
      }
    } else {
      const dx = player.x - plat.currX;
      const dz = player.z - plat.currZ;
      const dist = Math.hypot(dx, dz);
      const minDist = plat.radius + player.radius * 0.4;
      if (dist < minDist && dist > 0.0001) {
        player.x = plat.currX + (dx / dist) * minDist;
        player.z = plat.currZ + (dz / dist) * minDist;
      }
    }
  }

  // Kiểm tra tiếp đất (landing / standing) trên mặt trên của đảo và bệ
  let landedPlatform: PlatformState | null = null;
  let bestTopY = -Infinity;

  for (let i = 0; i < world.platforms.length; i++) {
    const plat = world.platforms[i];
    if (!isWithinPlatformFootprint(player.x, player.z, player.radius, plat)) continue;

    // Bắt mặt trên khi đang rơi xuống qua mặt phẳng topY hoặc bám dính mặt đất
    const crossedTop =
      player.vy <= 0 &&
      prevY >= plat.currTopY - 0.28 &&
      player.y <= plat.currTopY + 0.14;
    const stickToMoving =
      wasGrounded &&
      player.groundPlatformId === plat.id &&
      player.vy <= 0.1 &&
      Math.abs(player.y - plat.currTopY) <= 0.32;

    if ((crossedTop || stickToMoving) && plat.currTopY > bestTopY) {
      bestTopY = plat.currTopY;
      landedPlatform = plat;
    }
  }

  if (landedPlatform) {
    const impactSpeed = Math.abs(player.vy);
    player.y = landedPlatform.currTopY;
    player.vy = 0;
    player.grounded = true;
    player.groundPlatformId = landedPlatform.id;
    if (landedPlatform.islandIndex > world.highestIslandReached) {
      world.highestIslandReached = landedPlatform.islandIndex;
    }
    if (!wasGrounded && impactSpeed > 3.0) {
      player.squashX = 1.22;
      player.squashY = 0.78;
      player.squashZ = 1.22;
      events.push({ type: 'land', x: player.x, y: player.y, z: player.z });
    }
  } else {
    player.grounded = false;
    player.groundPlatformId = null;
  }

  // Cập nhật chu kỳ bước đi đồng bộ theo quãng đường di chuyển (tránh trượt chân)
  const horizSpeed = Math.hypot(player.vx, player.vz);
  if (player.grounded && horizSpeed > 0.2) {
    player.walkCycle += horizSpeed * dt * 1.45;
  }

  // 6. Kiểm tra kích hoạt Checkpoint
  for (let i = 0; i < world.checkpoints.length; i++) {
    const cp = world.checkpoints[i];
    if (cp.id <= world.activeCheckpointId) continue;
    const dx = player.x - cp.x;
    const dz = player.z - cp.z;
    const dy = Math.abs(player.y - cp.y);
    if (dx * dx + dz * dz <= cp.radius * cp.radius && dy < 2.0) {
      world.activeCheckpointId = cp.id;
      events.push({
        type: 'checkpoint',
        x: cp.x,
        y: cp.y,
        z: cp.z,
        checkpointName: cp.name,
      });
    }
  }

  // 7. Thu thập 12 tinh thể năng lượng
  const playerCenterY = player.y + player.height * 0.5;
  for (let i = 0; i < world.crystals.length; i++) {
    const c = world.crystals[i];
    if (c.collected) continue;
    const dx = player.x - c.x;
    const dy = playerCenterY - c.y;
    const dz = player.z - c.z;
    if (dx * dx + dy * dy + dz * dz <= PHYSICS.CRYSTAL_PICKUP_RADIUS * PHYSICS.CRYSTAL_PICKUP_RADIUS) {
      c.collected = true;
      world.crystalsCollected += 1;
      const remaining = world.totalCrystals - world.crystalsCollected;
      events.push({
        type: 'crystal',
        x: c.x,
        y: c.y,
        z: c.z,
        collected: world.crystalsCollected,
        remaining,
      });
      if (world.crystalsCollected >= world.totalCrystals && !world.portalUnlocked) {
        world.portalUnlocked = true;
        events.push({
          type: 'portal_unlock',
          x: world.portal.x,
          y: world.portal.y + 1.5,
          z: world.portal.z,
        });
      }
    }
  }

  // 8. Cập nhật Drone bóng tối & kiểm tra va chạm (mất 1 mạng + đẩy lùi)
  updateDrones(world, dt, events);
  if (player.invulnTimer <= 0) {
    for (let i = 0; i < world.drones.length; i++) {
      const d = world.drones[i];
      const dx = player.x - d.x;
      const dy = playerCenterY - d.y;
      const dz = player.z - d.z;
      const hitDist = player.radius + d.radius;
      if (dx * dx + dy * dy + dz * dz <= hitDist * hitDist) {
        world.lives = Math.max(0, world.lives - 1);
        world.hitstopTimer = 0.05;
        world.camera.trauma = Math.min(1, world.camera.trauma + 0.65);
        player.invulnTimer = PHYSICS.INVULN_DURATION;
        player.hitFlashTimer = 0.22;

        // Đẩy lùi ngược hướng drone + nảy nhẹ lên
        const horizDist = Math.hypot(dx, dz) || 1;
        player.vx = (dx / horizDist) * PHYSICS.KNOCKBACK_H;
        player.vz = (dz / horizDist) * PHYSICS.KNOCKBACK_H;
        player.vy = PHYSICS.KNOCKBACK_V;
        player.grounded = false;
        player.groundPlatformId = null;
        player.squashX = 1.25;
        player.squashY = 0.75;
        player.squashZ = 1.25;

        events.push({ type: 'drone_hit', x: player.x, y: playerCenterY, z: player.z });

        if (world.lives <= 0) {
          world.phase = 'defeat';
          events.push({ type: 'defeat' });
        }
        break;
      }
    }
  }

  // 9. Rơi xuống vực -> mất 1 mạng và hồi sinh tại checkpoint gần nhất
  if (world.phase === 'playing' && player.y < world.fallYThreshold) {
    world.lives = Math.max(0, world.lives - 1);
    world.camera.trauma = Math.min(1, world.camera.trauma + 0.55);
    events.push({ type: 'fall', x: player.x, y: player.y, z: player.z });

    if (world.lives <= 0) {
      world.phase = 'defeat';
      events.push({ type: 'defeat' });
    } else {
      respawnAtCheckpoint(world);
    }
  }

  // 10. Kiểm tra bước vào Cổng dịch chuyển về nhà (khi đã mở khoá đủ 12/12 tinh thể)
  if (world.phase === 'playing' && world.portalUnlocked) {
    const dx = player.x - world.portal.x;
    const dz = player.z - world.portal.z;
    const dy = Math.abs(player.y - world.portal.y);
    if (dx * dx + dz * dz <= world.portal.radius * world.portal.radius && dy < 3.0) {
      world.phase = 'victory';
      events.push({
        type: 'victory',
        x: world.portal.x,
        y: world.portal.y + 1.5,
        z: world.portal.z,
      });
    }
  }

  return events;
}
