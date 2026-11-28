'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import {
  GamePhase,
  GameWorldState,
  InputFrame,
  StepEvent,
  applyCameraLook,
  clampCameraZoom,
  createInitialWorld,
  stepGameWorld,
} from '@/lib/gameLogic';
import { GameAudioEngine } from '@/lib/audioEngine';
import { FloatingIslandScene } from '@/lib/threeScene';

interface HudSnapshot {
  phase: GamePhase;
  crystals: number;
  totalCrystals: number;
  lives: number;
  maxLives: number;
  portalUnlocked: boolean;
  checkpointName: string;
  highestIsland: number;
  runTime: number;
  pointerLocked: boolean;
}

function formatRunTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Biểu tượng tinh thể SVG đồng bộ hình khối & màu sắc với tinh thể trong thế giới 3D */
function CrystalIcon({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
      <polygon
        points="14,2 23,11 14,26 5,11"
        fill="#35d6f5"
        stroke="#1c2748"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <polygon points="14,2 23,11 14,13" fill="#9bf8ff" />
      <polygon points="14,2 5,11 14,13" fill="#5ce1e6" />
      <polygon points="14,13 23,11 14,26" fill="#22a9cf" />
      <polygon points="14,5 17,10 14,11.5 11,10" fill="#fff9db" opacity="0.85" />
    </svg>
  );
}

/** Biểu tượng mạng sống (trái tim lõi năng lượng) có 2 trạng thái đầy / rỗng */
function HeartSocketIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
      <path
        d="M12 21s-7.4-4.7-9.4-9.1C1.1 8.5 3.1 4.5 6.8 4.5c2.1 0 3.7 1.1 5.2 2.9 1.5-1.8 3.1-2.9 5.2-2.9 3.7 0 5.7 4 4.2 7.4C19.4 16.3 12 21 12 21z"
        fill={filled ? '#ff6b8b' : 'rgba(28, 39, 72, 0.25)'}
        stroke="#1c2748"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {filled && (
        <path
          d="M6.8 7.4c-1.1 0-1.9.9-2 2.1"
          fill="none"
          stroke="#ffeef3"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

/** Biểu tượng Đảo Bay vẽ bằng SVG thuần cho màn hình tiêu đề */
function FloatingIslandEmblem() {
  return (
    <svg
      viewBox="0 0 120 76"
      className="w-24 h-16 mx-auto mb-2 drop-shadow-sm"
      aria-hidden="true"
    >
      {/* Mây nền */}
      <ellipse cx="26" cy="52" rx="18" ry="8" fill="#ffffff" opacity="0.88" />
      <ellipse cx="94" cy="48" rx="16" ry="7" fill="#ffffff" opacity="0.85" />
      {/* Khối đá thuôn dưới đảo */}
      <polygon
        points="28,36 92,36 74,56 60,70 44,54"
        fill="#b8a1d9"
        stroke="#1f2a4c"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <polygon points="60,36 92,36 74,56 60,70" fill="#9b83c2" />
      {/* Mặt cỏ pastel */}
      <path
        d="M24 36 C24 28, 96 28, 96 36 C96 42, 24 42, 24 36 Z"
        fill="#8ae0a6"
        stroke="#1f2a4c"
        strokeWidth="2.6"
      />
      {/* Cây thông pastel trái */}
      <polygon
        points="39,14 48,32 30,32"
        fill="#69cf93"
        stroke="#1f2a4c"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Tinh thể lơ lửng giữa đảo */}
      <polygon
        points="60,4 69,16 60,28 51,16"
        fill="#62f0ff"
        stroke="#1f2a4c"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <polygon points="60,4 69,16 60,18" fill="#d2fcff" />
      {/* Cây hoa pastel phải */}
      <polygon
        points="82,17 90,32 74,32"
        fill="#f6c1d3"
        stroke="#1f2a4c"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function FloatingIslandGame() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<FloatingIslandScene | null>(null);
  const audioRef = useRef<GameAudioEngine | null>(null);
  const worldRef = useRef<GameWorldState>(createInitialWorld(false));
  const keysRef = useRef<Set<string>>(new Set());
  const jumpQueuedRef = useRef<boolean>(false);
  const draggingRef = useRef<boolean>(false);
  const lastMouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const toastTimerRef = useRef<number | null>(null);

  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'title',
    crystals: 0,
    totalCrystals: 12,
    lives: 3,
    maxLives: 3,
    portalUnlocked: false,
    checkpointName: 'Đảo Bình Minh',
    highestIsland: 1,
    runTime: 0,
    pointerLocked: false,
  });

  const syncBodyState = useCallback((phase: GamePhase) => {
    if (typeof document === 'undefined') return;
    const mapped =
      phase === 'victory' || phase === 'defeat' ? 'gameover' : phase;
    document.body.dataset.state = mapped;
    document.body.dataset.outcome =
      phase === 'victory' ? 'victory' : phase === 'defeat' ? 'defeat' : '';
  }, []);

  const showToast = useCallback((message: string, durationMs = 2400) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  const pushHudSnapshot = useCallback(
    (force = false) => {
      const w = worldRef.current;
      const cp =
        w.checkpoints.find((c) => c.id === w.activeCheckpointId) ??
        w.checkpoints[0];
      const pointerLocked =
        typeof document !== 'undefined' &&
        document.pointerLockElement === sceneRef.current?.renderer.domElement;

      setHud((prev) => {
        const roundedTime = Math.floor(w.runTime);
        if (
          !force &&
          prev.phase === w.phase &&
          prev.crystals === w.crystalsCollected &&
          prev.lives === w.lives &&
          prev.portalUnlocked === w.portalUnlocked &&
          prev.checkpointName === cp.name &&
          prev.highestIsland === w.highestIslandReached &&
          prev.pointerLocked === pointerLocked &&
          Math.floor(prev.runTime) === roundedTime
        ) {
          return prev;
        }
        return {
          phase: w.phase,
          crystals: w.crystalsCollected,
          totalCrystals: w.totalCrystals,
          lives: w.lives,
          maxLives: w.maxLives,
          portalUnlocked: w.portalUnlocked,
          checkpointName: cp.name,
          highestIsland: w.highestIslandReached,
          runTime: w.runTime,
          pointerLocked,
        };
      });
    },
    []
  );

  const startOrRestartGame = useCallback(
    (fromTitle = false) => {
      audioRef.current?.unlock();
      audioRef.current?.setAmbientPaused(false);
      keysRef.current.clear();
      jumpQueuedRef.current = false;

      if (fromTitle && worldRef.current.phase === 'title') {
        worldRef.current.phase = 'playing';
      } else {
        worldRef.current = createInitialWorld(true);
      }

      syncBodyState('playing');
      sceneRef.current?.syncFromWorld(worldRef.current, 0.016, true);
      pushHudSnapshot(true);

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      showToast('Thu thập đủ 12 tinh thể để mở Cổng Về Nhà!', 2800);
    },
    [pushHudSnapshot, showToast, syncBodyState]
  );

  const togglePause = useCallback(() => {
    const w = worldRef.current;
    if (w.phase === 'playing') {
      w.phase = 'paused';
      keysRef.current.clear();
      jumpQueuedRef.current = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      audioRef.current?.setAmbientPaused(true);
      syncBodyState('paused');
      pushHudSnapshot(true);
    } else if (w.phase === 'paused') {
      w.phase = 'playing';
      keysRef.current.clear();
      audioRef.current?.setAmbientPaused(false);
      syncBodyState('playing');
      pushHudSnapshot(true);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
  }, [pushHudSnapshot, syncBodyState]);

  const returnToTitle = useCallback(() => {
    keysRef.current.clear();
    jumpQueuedRef.current = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    worldRef.current = createInitialWorld(false);
    audioRef.current?.setAmbientPaused(true);
    syncBodyState('title');
    sceneRef.current?.syncFromWorld(worldRef.current, 0.016, true);
    pushHudSnapshot(true);
  }, [pushHudSnapshot, syncBodyState]);

  const handleToggleMute = useCallback(() => {
    audioRef.current?.unlock();
    const nextMuted = audioRef.current ? audioRef.current.toggleMute() : !muted;
    setMuted(nextMuted);
  }, [muted]);

  // Ref giữ các callback ổn định để vòng lặp WebGL không bao giờ bị khởi tạo lại
  const callbacksRef = useRef({
    startOrRestartGame,
    togglePause,
    handleToggleMute,
    syncBodyState,
    pushHudSnapshot,
    showToast,
  });
  useEffect(() => {
    callbacksRef.current = {
      startOrRestartGame,
      togglePause,
      handleToggleMute,
      syncBodyState,
      pushHudSnapshot,
      showToast,
    };
  }, [
    startOrRestartGame,
    togglePause,
    handleToggleMute,
    syncBodyState,
    pushHudSnapshot,
    showToast,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    worldRef.current = createInitialWorld(autostart);
    callbacksRef.current.syncBodyState(worldRef.current.phase);

    const audio = new GameAudioEngine();
    audioRef.current = audio;

    const sceneEngine = new FloatingIslandScene(container, worldRef.current);
    sceneRef.current = sceneEngine;
    callbacksRef.current.pushHudSnapshot(true);

    // Cho phép kiểm thử trạng thái nhanh mà không thay đổi luật chơi
    const canvas = sceneEngine.renderer.domElement;

    const processEvents = (events: StepEvent[]) => {
      if (events.length === 0) return;
      sceneEngine.handleEvents(events);
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'jump') {
          audio.playJump(false);
        } else if (ev.type === 'double_jump') {
          audio.playJump(true);
        } else if (ev.type === 'land') {
          audio.playLand();
        } else if (ev.type === 'crystal') {
          audio.playCrystal(ev.collected ?? 1);
          const rem = ev.remaining ?? 0;
          if (rem > 0) {
            callbacksRef.current.showToast(`+1 Tinh thể! Còn ${rem} cái nữa`);
          } else {
            callbacksRef.current.showToast(
              'Đủ 12/12 tinh thể! Cổng Về Nhà đã mở trên Đảo Hoàng Hôn!',
              3600
            );
          }
        } else if (ev.type === 'portal_unlock') {
          audio.playPortalUnlock();
        } else if (ev.type === 'checkpoint') {
          audio.playCheckpoint();
          callbacksRef.current.showToast(
            `Đã kích hoạt điểm hồi sinh: ${ev.checkpointName ?? ''}`
          );
        } else if (ev.type === 'drone_telegraph') {
          audio.playTelegraph();
        } else if (ev.type === 'drone_hit') {
          audio.playHit();
          callbacksRef.current.showToast('Chạm phải Drone bóng tối! (-1 mạng)', 1800);
        } else if (ev.type === 'fall') {
          audio.playHit();
          if (worldRef.current.lives > 0) {
            callbacksRef.current.showToast('Rơi khỏi đảo! Hồi sinh tại checkpoint (-1 mạng)', 2000);
          }
        } else if (ev.type === 'victory') {
          audio.playVictory();
          if (document.pointerLockElement) document.exitPointerLock?.();
          callbacksRef.current.syncBodyState('victory');
        } else if (ev.type === 'defeat') {
          audio.playGameOver();
          if (document.pointerLockElement) document.exitPointerLock?.();
          callbacksRef.current.syncBodyState('defeat');
        }
      }
      callbacksRef.current.pushHudSnapshot(true);
    };

    // Bộ lắng nghe bàn phím toàn cục trên window
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      const w = worldRef.current;

      if (w.phase === 'title') {
        if (code === 'Enter' || code === 'Space') {
          e.preventDefault();
          callbacksRef.current.startOrRestartGame(true);
        }
        return;
      }

      if (code === 'KeyM') {
        callbacksRef.current.handleToggleMute();
        return;
      }

      if (code === 'KeyR' && (w.phase === 'defeat' || w.phase === 'victory' || w.phase === 'paused')) {
        e.preventDefault();
        callbacksRef.current.startOrRestartGame(false);
        return;
      }

      if (code === 'Escape' || code === 'KeyP') {
        if (w.phase === 'playing' || w.phase === 'paused') {
          e.preventDefault();
          callbacksRef.current.togglePause();
        }
        return;
      }

      if (w.phase !== 'playing') return;

      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      if (code === 'Space' && !keysRef.current.has('Space')) {
        jumpQueuedRef.current = true;
      }
      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlurOrHide = () => {
      keysRef.current.clear();
      jumpQueuedRef.current = false;
      draggingRef.current = false;
    };

    // Xoay camera mượt bằng chuột (Pointer Lock + dự phòng kéo chuột khi không lock)
    const onCanvasMouseDown = (e: MouseEvent) => {
      if (worldRef.current.phase !== 'playing') return;
      audio.unlock();
      draggingRef.current = true;
      lastMouseRef.current = { x: e.clientX, y: e.clientY };
      if (document.pointerLockElement !== canvas) {
        try {
          canvas.requestPointerLock?.();
        } catch {
          // Bỏ qua nếu môi trường iframe chặn pointer lock, dùng drag fallback mượt mà
        }
      }
    };

    const onWindowMouseUp = () => {
      draggingRef.current = false;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (worldRef.current.phase !== 'playing') return;
      if (document.pointerLockElement === canvas) {
        applyCameraLook(worldRef.current.camera, e.movementX, e.movementY, 0.0026);
      } else if (draggingRef.current) {
        const dx = e.clientX - lastMouseRef.current.x;
        const dy = e.clientY - lastMouseRef.current.y;
        lastMouseRef.current = { x: e.clientX, y: e.clientY };
        applyCameraLook(worldRef.current.camera, dx, dy, 0.0045);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (worldRef.current.phase !== 'playing') return;
      e.preventDefault();
      worldRef.current.camera.targetDistance = clampCameraZoom(
        worldRef.current.camera.targetDistance,
        e.deltaY
      );
    };

    const onPointerLockChange = () => {
      callbacksRef.current.pushHudSnapshot(true);
    };

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      sceneEngine.resize(w, h);
      sceneEngine.render();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', onBlurOrHide);
    canvas.addEventListener('mousedown', onCanvasMouseDown);
    window.addEventListener('mouseup', onWindowMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('resize', onResize);

    // Vòng lặp 60 FPS trên GPU và điều tiết afterDraw() trên Software WebGL
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let hudSyncAccum = 0;

    const afterDraw = (cb: () => void) => {
      const gl = sceneEngine.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const keys = keysRef.current;
      const forward =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const right =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

      // Hỗ trợ xoay camera nhẹ bằng Q / E nếu người chơi không dùng chuột
      if (worldRef.current.phase === 'playing') {
        if (keys.has('KeyQ')) applyCameraLook(worldRef.current.camera, -16 * rawDt * 60, 0, 0.0024);
        if (keys.has('KeyE')) applyCameraLook(worldRef.current.camera, 16 * rawDt * 60, 0, 0.0024);
      }

      const input: InputFrame = {
        forward,
        right,
        jumpJustPressed: jumpQueuedRef.current,
        jumpHeld: keys.has('Space'),
      };
      jumpQueuedRef.current = false;

      const events = stepGameWorld(worldRef.current, input, rawDt);
      processEvents(events);

      sceneEngine.syncFromWorld(worldRef.current, rawDt, false);
      sceneEngine.render();

      hudSyncAccum += rawDt;
      if (hudSyncAccum >= 0.25) {
        hudSyncAccum = 0;
        callbacksRef.current.pushHudSnapshot(false);
      }

      if (sceneEngine.isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (sceneEngine.isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);

      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurOrHide);
      document.removeEventListener('visibilitychange', onBlurOrHide);
      canvas.removeEventListener('mousedown', onCanvasMouseDown);
      window.removeEventListener('mouseup', onWindowMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('wheel', onWheel);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('resize', onResize);

      if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }
      audio.dispose();
      sceneEngine.dispose();
      sceneRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#bde4ff]">
      {/* Vùng dựng 3D tách biệt hoàn toàn khỏi cây React HUD */}
      <div
        ref={mountRef}
        data-testid="game-canvas-container"
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Lớp phủ HUD (pointer-events-none để không cản chuột vào canvas) */}
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
        {/* Thanh HUD góc trên khi đang chơi */}
        {hud.phase !== 'title' && (
          <div className="flex items-start justify-between gap-4">
            {/* Góc trên trái: Số tinh thể X/12 và số mạng sống */}
            <section
              aria-label="Trạng thái người chơi"
              className="min-w-0 flex flex-col gap-1.5 sm:gap-2 rounded-2xl border-2 border-[#1f2a4c]/20 bg-[#fffaf0]/90 px-3 py-2 sm:px-4 sm:py-3 shadow-[0_8px_24px_rgba(31,42,76,0.14)]"
            >
              <div className="flex items-center gap-2.5 sm:gap-4">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <CrystalIcon className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
                  <div className="leading-none">
                    <div className="text-[10px] sm:text-[11px] font-bold tracking-wider text-[#5b678a] whitespace-nowrap">
                      TINH THỂ
                    </div>
                    <div
                      data-testid="crystal-counter"
                      className="font-display text-lg sm:text-2xl font-extrabold tabular-nums text-[#1c2748]"
                    >
                      {hud.crystals}/{hud.totalCrystals}
                    </div>
                  </div>
                </div>

                <div className="h-7 sm:h-8 w-[2px] bg-[#1f2a4c]/12 shrink-0" aria-hidden="true" />

                <div className="leading-none">
                  <div className="mb-1 text-[10px] sm:text-[11px] font-bold tracking-wider text-[#5b678a] whitespace-nowrap">
                    MẠNG SỐNG
                  </div>
                  <div
                    data-testid="lives-counter"
                    aria-label={`Còn ${hud.lives} trên ${hud.maxLives} mạng`}
                    className="flex items-center gap-0.5 sm:gap-1"
                  >
                    {Array.from({ length: hud.maxLives }).map((_, i) => (
                      <HeartSocketIcon key={i} filled={i < hud.lives} />
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 sm:gap-3 border-t border-[#1f2a4c]/10 pt-1 text-[11px] sm:text-xs font-semibold text-[#3f4d75]">
                <span className="truncate">
                  {hud.portalUnlocked
                    ? 'Cổng Về Nhà đã mở!'
                    : `Hồi sinh: ${hud.checkpointName}`}
                </span>
                <span className="tabular-nums text-[#6d799c] shrink-0">
                  {formatRunTime(hud.runTime)}
                </span>
              </div>
            </section>

            {/* Góc trên phải: Nút bật/tắt âm thanh, tạm dừng, chơi lại, tải file HTML */}
            <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleToggleMute();
                }}
                aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
                title={muted ? 'Bật âm thanh (M)' : 'Tắt âm thanh (M)'}
                className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border-2 border-[#1f2a4c]/20 bg-[#fffaf0]/92 text-[#1c2748] shadow-sm transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#2ca6d8]"
              >
                {muted ? <VolumeX className="h-4 w-4 sm:h-5 sm:w-5" /> : <Volume2 className="h-4 w-4 sm:h-5 sm:w-5" />}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  togglePause();
                }}
                aria-label={hud.phase === 'paused' ? 'Tiếp tục trò chơi' : 'Tạm dừng trò chơi'}
                title="Tạm dừng (Esc / P)"
                className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl border-2 border-[#1f2a4c]/20 bg-[#fffaf0]/92 text-[#1c2748] shadow-sm transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#2ca6d8]"
              >
                {hud.phase === 'paused' ? (
                  <Play className="h-4 w-4 sm:h-5 sm:w-5" />
                ) : (
                  <Pause className="h-4 w-4 sm:h-5 sm:w-5" />
                )}
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  startOrRestartGame(false);
                }}
                aria-label="Chơi lại từ đầu"
                title="Chơi lại (R)"
                className="hidden sm:flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#1f2a4c]/20 bg-[#fffaf0]/92 text-[#1c2748] shadow-sm transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#2ca6d8]"
              >
                <RotateCcw className="h-5 w-5" />
              </button>

              <a
                href="/index.html"
                download="hon-dao-bay.html"
                aria-label="Tải file index.html độc lập"
                title="Tải 1 file HTML độc lập"
                className="hidden sm:flex h-11 items-center gap-1.5 rounded-xl border-2 border-[#1f2a4c]/20 bg-[#fffaf0]/92 px-3 text-xs font-bold text-[#1c2748] shadow-sm transition-transform hover:scale-105 active:scale-95 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>index.html</span>
              </a>
            </div>
          </div>
        )}

        {/* Thông báo ngắn nổi bật gọn ở vùng trời trên cùng, không che tầm nhìn robot */}
        {toast && hud.phase === 'playing' && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-4 sm:top-6 left-1/2 -translate-x-1/2 max-w-[90vw] rounded-xl border-2 border-[#1f2a4c]/18 bg-[#fffbf0]/95 px-5 py-2 text-center text-sm font-bold text-[#1c2748] shadow-[0_8px_20px_rgba(31,42,76,0.16)]"
          >
            {toast}
          </div>
        )}

        {/* Gợi ý thao tác gọn dưới đáy khi đang chơi */}
        {hud.phase === 'playing' && (
          <div className="mt-auto flex justify-center">
            <p className="max-w-full rounded-lg bg-[#1c2748]/74 px-3.5 py-1.5 text-center text-[11px] sm:text-xs font-medium text-[#f5f7ff]">
              WASD / Mũi tên: Di chuyển · Space: Nhảy &amp; Nhảy kép ·{' '}
              {hud.pointerLocked
                ? 'Di chuyển chuột: Xoay góc nhìn · Esc: Thoát chuột'
                : 'Bấm màn hình: Xoay chuột · Cuộn: Zoom'}
            </p>
          </div>
        )}
      </div>

      {/* Màn hình tiêu đề khởi đầu (giữ không gian trời thoáng để nhìn toàn cảnh 3 hòn đảo bay) */}
      {hud.phase === 'title' && (
        <div className="fixed inset-0 z-20 flex flex-col items-center justify-between p-6 sm:p-10 pointer-events-none">
          <div className="pointer-events-auto mt-2 sm:mt-4 w-full max-w-lg rounded-3xl border-2 border-[#1f2a4c]/18 bg-[#fffaf0]/92 px-7 py-6 text-center shadow-[0_18px_48px_rgba(31,42,76,0.2)]">
            <FloatingIslandEmblem />
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-[#1c2748]">
              Hòn Đảo Bay
            </h1>
            <p className="mt-2 text-sm sm:text-base font-medium text-[#465378]">
              Đồng hành cùng chú robot nhỏ vượt 3 hòn đảo lơ lửng, thu thập đủ 12 tinh thể năng lượng để mở Cổng Về Nhà.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={() => startOrRestartGame(true)}
                className="inline-flex items-center justify-center rounded-2xl border-2 border-[#1c2748] bg-[#ffd56b] px-7 py-3 font-display text-base font-extrabold text-[#1c2748] shadow-[0_4px_0_#1c2748] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 whitespace-nowrap cursor-pointer"
              >
                Nhấn Enter để bắt đầu
              </button>

              <a
                href="/index.html"
                download="hon-dao-bay.html"
                className="inline-flex items-center gap-2 rounded-2xl border-2 border-[#1c2748]/25 bg-white px-4 py-3 text-sm font-bold text-[#1c2748] transition-colors hover:bg-[#f2ecff] whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                Tải 1 file HTML
              </a>
            </div>
          </div>

          <p className="rounded-xl bg-[#1c2748]/78 px-4 py-2 text-center text-xs sm:text-sm font-medium text-[#f7f9ff]">
            WASD / Mũi tên: Di chuyển · Space: Nhảy & Nhảy kép · Chuột: Xoay camera · Cuộn: Zoom 4–12 · M: Âm thanh
          </p>
        </div>
      )}

      {/* Hộp thoại Tạm dừng */}
      {hud.phase === 'paused' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#1c2748]/45 p-4"
        >
          <div className="w-full max-w-sm rounded-3xl border-2 border-[#1c2748]/20 bg-[#fffaf0] p-7 text-center shadow-2xl">
            <h2 id="pause-title" className="font-display text-3xl font-extrabold text-[#1c2748]">
              Tạm Dừng
            </h2>
            <p className="mt-2 text-sm text-[#4a577a]">
              Tinh thể đã thu thập: <strong className="tabular-nums">{hud.crystals}/12</strong> · Mạng còn lại:{' '}
              <strong className="tabular-nums">{hud.lives}</strong>
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={togglePause}
                className="w-full rounded-xl border-2 border-[#1c2748] bg-[#ffd56b] py-3 font-display text-base font-extrabold text-[#1c2748] shadow-[0_3px_0_#1c2748] cursor-pointer"
              >
                Tiếp tục phiêu lưu
              </button>
              <button
                type="button"
                onClick={() => startOrRestartGame(false)}
                className="w-full rounded-xl border-2 border-[#1c2748]/20 bg-white py-2.5 text-sm font-bold text-[#1c2748] hover:bg-[#f2ecff] cursor-pointer"
              >
                Chơi lại từ đầu (R)
              </button>
              <button
                type="button"
                onClick={returnToTitle}
                className="w-full rounded-xl py-2 text-sm font-semibold text-[#5b678a] hover:text-[#1c2748] cursor-pointer"
              >
                Về màn hình chính
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Màn hình Chiến thắng */}
      {hud.phase === 'victory' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="victory-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#1c2748]/45 p-4"
        >
          <div className="w-full max-w-md rounded-3xl border-2 border-[#1c2748]/20 bg-[#fffaf0] p-7 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#d8f8ff] border-2 border-[#1c2748]/15">
              <CrystalIcon className="h-9 w-9" />
            </div>
            <h2 id="victory-title" className="font-display text-3xl font-extrabold text-[#1c2748]">
              Về Nhà Thành Công!
            </h2>
            <p className="mt-2 text-sm font-medium text-[#465378]">
              Chú robot đã thu thập trọn vẹn 12 tinh thể năng lượng và kích hoạt Cổng Dịch Chuyển.
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl bg-[#f3eeff] p-3">
                <div className="text-[11px] font-bold text-[#5e5285]">TINH THỂ</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-[#1c2748]">
                  {hud.crystals}/12
                </div>
              </div>
              <div className="rounded-xl bg-[#e6f7ff] p-3">
                <div className="text-[11px] font-bold text-[#2b6b8a]">THỜI GIAN</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-[#1c2748]">
                  {formatRunTime(hud.runTime)}
                </div>
              </div>
              <div className="rounded-xl bg-[#fff0e0] p-3">
                <div className="text-[11px] font-bold text-[#8c5a2b]">MẠNG CÒN</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-[#1c2748]">
                  {hud.lives}/{hud.maxLives}
                </div>
              </div>
            </div>

            <button
              type="button"
              data-start="true"
              onClick={() => startOrRestartGame(false)}
              className="mt-6 w-full rounded-2xl border-2 border-[#1c2748] bg-[#8be0a4] py-3 font-display text-base font-extrabold text-[#1c2748] shadow-[0_4px_0_#1c2748] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 cursor-pointer"
            >
              Chơi lại
            </button>
          </div>
        </div>
      )}

      {/* Màn hình Game Over */}
      {hud.phase === 'defeat' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gameover-title"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#1c2748]/55 p-4"
        >
          <div className="w-full max-w-md rounded-3xl border-2 border-[#1c2748]/25 bg-[#fffaf0] p-7 text-center shadow-2xl">
            <h2 id="gameover-title" className="font-display text-3xl font-extrabold text-[#c93457]">
              Hết Mạng Rồi!
            </h2>
            <p className="mt-2 text-sm font-medium text-[#465378]">
              Chú robot đã cạn năng lượng giữa mây trời. Nhấn phím <strong>R</strong> hoặc bấm nút bên dưới để thử lại.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 text-center">
              <div className="rounded-xl bg-[#e6f7ff] p-3">
                <div className="text-[11px] font-bold text-[#2b6b8a]">TINH THỂ ĐÃ NHẶT</div>
                <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-[#1c2748]">
                  {hud.crystals}/12
                </div>
              </div>
              <div className="rounded-xl bg-[#f3eeff] p-3">
                <div className="text-[11px] font-bold text-[#5e5285]">ĐẢO ĐẠT ĐƯỢC</div>
                <div className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-[#1c2748]">
                  Đảo {hud.highestIsland}/3
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                data-start="true"
                onClick={() => startOrRestartGame(false)}
                className="w-full rounded-2xl border-2 border-[#1c2748] bg-[#ffd56b] py-3 font-display text-base font-extrabold text-[#1c2748] shadow-[0_4px_0_#1c2748] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 cursor-pointer"
              >
                Chơi lại (R)
              </button>
              <button
                type="button"
                onClick={returnToTitle}
                className="w-full rounded-xl py-2 text-sm font-semibold text-[#5b678a] hover:text-[#1c2748] cursor-pointer"
              >
                Về màn hình chính
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
