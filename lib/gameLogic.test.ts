import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHYSICS,
  applyCameraLook,
  clampCameraZoom,
  createInitialWorld,
  stepGameWorld,
} from './gameLogic';

const IDLE_INPUT = {
  forward: 0,
  right: 0,
  jumpJustPressed: false,
  jumpHeld: false,
};

test('world initializes cleanly with 12 crystals, 3 lives, and robot grounded on Island 1', () => {
  const world = createInitialWorld(true);
  assert.equal(world.phase, 'playing');
  assert.equal(world.lives, 3);
  assert.equal(world.crystals.length, 12);
  assert.equal(world.drones.length, 4);
  assert.equal(world.player.grounded, true);
  assert.equal(world.player.y, 0);

  // Robot survives idle frames without falling through Island 1
  for (let i = 0; i < 60; i++) {
    stepGameWorld(world, IDLE_INPUT, 1 / 60);
  }
  assert.equal(world.player.grounded, true);
  assert.equal(world.player.y, 0);
  assert.equal(world.lives, 3);
});

test('jump and double jump work cleanly and land without tunneling through the island', () => {
  const world = createInitialWorld(true);

  // First jump
  const ev1 = stepGameWorld(
    world,
    { forward: 0, right: 0, jumpJustPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(ev1.some((e) => e.type === 'jump'), true);
  assert.equal(world.player.grounded, false);
  assert.equal(world.player.jumpsRemaining, 1);

  // Ascend a few frames then double jump
  for (let i = 0; i < 12; i++) {
    stepGameWorld(world, { forward: 0, right: 0, jumpJustPressed: false, jumpHeld: true }, 1 / 60);
  }
  const heightBeforeDouble = world.player.y;
  const ev2 = stepGameWorld(
    world,
    { forward: 0, right: 0, jumpJustPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(ev2.some((e) => e.type === 'double_jump'), true);
  assert.equal(world.player.jumpsRemaining, 0);

  // Third mid-air jump should be ignored
  const ev3 = stepGameWorld(
    world,
    { forward: 0, right: 0, jumpJustPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(ev3.some((e) => e.type === 'jump' || e.type === 'double_jump'), false);

  // Reach apex higher than single jump then fall back to y = 0
  let maxH = heightBeforeDouble;
  for (let i = 0; i < 140; i++) {
    stepGameWorld(world, IDLE_INPUT, 1 / 60);
    if (world.player.y > maxH) maxH = world.player.y;
  }
  assert.ok(maxH > heightBeforeDouble + 1.0, 'double jump should add meaningful vertical height');
  assert.equal(world.player.grounded, true);
  assert.equal(world.player.y, 0);
});

test('falling off island deducts 1 life and respawns at latest checkpoint; 0 lives triggers defeat', () => {
  const world = createInitialWorld(true);
  // Activate Checkpoint 2
  world.player.x = world.checkpoints[1].x;
  world.player.y = world.checkpoints[1].y;
  world.player.z = world.checkpoints[1].z;
  const cpEvents = stepGameWorld(world, IDLE_INPUT, 1 / 60);
  assert.equal(cpEvents.some((e) => e.type === 'checkpoint'), true);
  assert.equal(world.activeCheckpointId, 1);

  // Drop below fall threshold
  world.player.x = 50;
  world.player.y = PHYSICS.FALL_Y - 1;
  world.player.z = 50;
  const fallEvents = stepGameWorld(world, IDLE_INPUT, 1 / 60);
  assert.equal(fallEvents.some((e) => e.type === 'fall'), true);
  assert.equal(world.lives, 2);
  assert.equal(world.player.x, world.checkpoints[1].x);
  assert.equal(world.player.z, world.checkpoints[1].z);

  // Lose remaining 2 lives -> defeat
  world.lives = 1;
  world.player.x = 50;
  world.player.y = PHYSICS.FALL_Y - 1;
  const defeatEvents = stepGameWorld(world, IDLE_INPUT, 1 / 60);
  assert.equal(defeatEvents.some((e) => e.type === 'defeat'), true);
  assert.equal(world.phase, 'defeat');
  assert.equal(world.lives, 0);
});

test('drone collision deducts 1 life, triggers knockback and invulnerability window', () => {
  const world = createInitialWorld(true);
  const drone = world.drones[0];
  world.player.x = drone.x;
  world.player.y = drone.y - 0.5;
  world.player.z = drone.z;
  world.player.invulnTimer = 0;

  const events = stepGameWorld(world, IDLE_INPUT, 1 / 60);
  assert.equal(events.some((e) => e.type === 'drone_hit'), true);
  assert.equal(world.lives, 2);
  assert.ok(world.player.vy > 0, 'drone hit should apply upward knockback');
  assert.ok(world.player.invulnTimer > 1.0, 'player should gain temporary invulnerability');
});

test('collecting all 12 crystals unlocks Home Portal and entering it triggers Victory', () => {
  const world = createInitialWorld(true);

  // Collect first 11 crystals
  for (let i = 0; i < 11; i++) {
    const c = world.crystals[i];
    world.player.x = c.x;
    world.player.y = c.y - 0.6;
    world.player.z = c.z;
    world.player.vy = 0;
    stepGameWorld(world, IDLE_INPUT, 1 / 60);
  }
  assert.equal(world.crystalsCollected, 11);
  assert.equal(world.portalUnlocked, false);

  // Collect 12th crystal -> unlocks portal
  const last = world.crystals[11];
  world.player.x = last.x;
  world.player.y = last.y - 0.6;
  world.player.z = last.z;
  const unlockEvents = stepGameWorld(world, IDLE_INPUT, 1 / 60);
  assert.equal(world.crystalsCollected, 12);
  assert.equal(world.portalUnlocked, true);
  assert.equal(unlockEvents.some((e) => e.type === 'portal_unlock'), true);

  // Walk into Home Portal -> Victory
  world.player.x = world.portal.x;
  world.player.y = world.portal.y;
  world.player.z = world.portal.z;
  const winEvents = stepGameWorld(world, IDLE_INPUT, 1 / 60);
  assert.equal(winEvents.some((e) => e.type === 'victory'), true);
  assert.equal(world.phase, 'victory');
});

test('camera pitch clamps cleanly without flipping and zoom stays in [4, 12]', () => {
  const world = createInitialWorld(true);
  applyCameraLook(world.camera, 100, -100000);
  assert.equal(world.camera.pitch, PHYSICS.CAMERA_MIN_PITCH);
  applyCameraLook(world.camera, 100, 100000);
  assert.equal(world.camera.pitch, PHYSICS.CAMERA_MAX_PITCH);

  let zoom = 8;
  for (let i = 0; i < 30; i++) zoom = clampCameraZoom(zoom, -100);
  assert.equal(zoom, 4);
  for (let i = 0; i < 30; i++) zoom = clampCameraZoom(zoom, 100);
  assert.equal(zoom, 12);
});
