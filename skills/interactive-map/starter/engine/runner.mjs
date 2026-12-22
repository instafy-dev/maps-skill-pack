// Personal guidance and preview use the same articulated model as the group.
// Load the WebGL renderer only when this route actually needs a runner.
import { SELF_COLORS } from './util.js';
import { createScene } from './avatar-scene.mjs';
import { avatar } from './avatars.mjs';

export function createRunner(container) {
  let pose;
  const scene = createScene(container, () => { if (pose) draw(pose); });
  if (!scene) throw new Error('Runner canvas unavailable');
  const el = scene.canvas;
  el.className = 'uw-runner';
  const anchor = .82;
  function draw(state) {
    pose = state;
    const ready = scene.begin(56, 76);
    el.classList.toggle('is-lost', !ready);
    if (!ready) return;
    // Match the projected heading convention used by the follow camera.
    scene.pose(28, 76 * anchor, 27, state.yaw, 58 * Math.PI / 180);
    avatar(scene.part, SELF_COLORS, 'run', state.metres, state.lean);
    scene.draw();
  }
  return { el, draw, destroy: scene.destroy, anchor };
}
