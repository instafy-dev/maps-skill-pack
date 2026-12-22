// The same cue appears during playback and on a reliable location match.
import { h } from './util.js';

const paths = {
  straight: 'M12 21V3m-7 7 7-7 7 7',
  right: 'M5 21v-8a5 5 0 0 1 5-5h10m-5-5 5 5-5 5',
  slight: 'M6 21v-4q0-3 2-5l9-9M9 3h8v8',
  sharp: 'M6 21V7q0-5 4-2l10 9m-8 0h8V6',
  uturn: 'M18 21V9a6 6 0 0 0-12 0v7m-4-4 4 4 4-4',
  circle: 'M12 22v-4a6 6 0 1 1 6-6m0 0 3-4m-3 4-4-3',
  arrive: 'M5 22V4c6-5 8 4 15 0v10c-7 4-9-5-15 0',
};
export function turnGlyph({ type, modifier }) {
  if (type === 'arrive') return 'arrive';
  if (/roundabout|rotary/.test(type)) return 'circle';
  if (modifier === 'uturn') return 'uturn';
  if (/slight/.test(modifier)) return 'slight';
  if (/sharp/.test(modifier)) return 'sharp';
  return /left|right/.test(modifier) ? 'right' : 'straight';
}

export function distance(m) {
  return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m < 10 ? '<10 m' : Math.round(m / 10) * 10 + ' m';
}

// A café can be a short out-and-back. Don't announce a turn on the return
// leg until the rider reaches the visit. Never infer turns from line bends.
export function nextCue(state, maneuver, visit, finishName) {
  if (!Number.isFinite(state?.along) || state.offRoute) return null;
  if (state.arrived) return { type: 'arrive', index: 'end', arrived: true, instruction: 'Arrived', street: finishName, distance: 0 };
  const cue = maneuver(state.along);
  if (state.next != null && visit && (!cue || state.distance + 1 < cue.distance)) {
    if (state.distance > 100) return null;
    return { type: 'arrive', index: 'stop-' + state.next, instruction: 'Next stop', street: visit.name, distance: state.distance };
  }
  return cue;
}

export function turnPanel(ui, { voice = false, bike = false, running = false, arrivalSummary = false } = {}) {
  const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arrow.setAttribute('viewBox', '0 0 24 24');
  arrow.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(arrow.namespaceURI, 'path');
  arrow.append(shape);
  const primary = h('strong'), secondary = h('span');
  const owner = h('small', { hidden: true }, 'You');
  const text = h('div.uw-turn-copy', owner, primary, secondary);
  const panel = h('div.uw-turn', { hidden: true }, arrow, text);
  const status = h('span.uw-turn-status', { role: 'status' });
  ui.root.append(panel, status);
  // Only device voices. Do not send destinations or street names to a network speech service.
  const synth = voice && window.SpeechSynthesisUtterance && window.speechSynthesis;
  let speaker, enabled = false, speaking, current, previous, announced;
  const toggle = h('button.uw-turn-voice', { type: 'button', 'aria-pressed': 'false', hidden: true });
  const icon = () => {
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.setAttribute('aria-label', enabled ? 'Mute directions' : 'Speak directions');
    const sound = enabled ? 'M15 8q4 4 0 8m3-11q7 7 0 14' : 'M16 9l6 6m0-6-6 6';
    toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3Z ' + sound + '"/></svg>';
  };
  function hush() {
    if (speaking) { speaking = null; synth.cancel(); }
  }
  function voices() {
    try { speaker = synth.getVoices().find(v => v.localService && /^en(?:-|$)/i.test(v.lang)); }
    catch { speaker = null; }
    toggle.hidden = !speaker;
    if (!speaker) { enabled = false; hush(); }
    icon();
  }
  function speak(cue, force = false) {
    if (!enabled || !cue || document.hidden) return;
    const { distance: metres, index, instruction, street } = cue;
    const phase = metres <= (bike ? 22 : running ? 15 : 10) ? 'near' : metres <= (bike ? 95 : running ? 65 : 45) ? 'approach' : 'far';
    const key = index + '-' + phase;
    if (!force && (phase === 'far' || key === announced)) return;
    announced = key;
    hush();
    const prefix = metres < 10 ? '' : 'In ' + distance(metres).replace(' km', ' kilometres').replace(' m', ' metres') + ', ';
    const message = new SpeechSynthesisUtterance(prefix + instruction + (street ? ', ' + street : ''));
    message.voice = speaker;
    message.lang = speaker.lang;
    message.onend = () => { if (speaking === message) speaking = null; };
    message.onerror = () => {
      if (speaking !== message) return;
      speaking = null;
      enabled = false;
      icon();
      ui.toast('Voice directions unavailable');
    };
    speaking = message;
    try { synth.speak(message); } catch { message.onerror(); }
  }
  if (synth) {
    panel.append(toggle);
    voices();
    synth.addEventListener?.('voiceschanged', voices);
    toggle.onclick = () => {
      enabled = !enabled;
      icon();
      if (enabled) speak(current, true); else hush();
    };
  }
  const hide = () => { if (document.hidden) hush(); };
  document.addEventListener('visibilitychange', hide);
  return {
    show(cue, inspecting = false) {
      current = cue;
      // Keep spoken arrival even when the sheet already shows the destination.
      panel.hidden = !cue || (arrivalSummary && cue.arrived);
      owner.hidden = !inspecting;
      if (!cue) { hush(); previous = null; status.textContent = ''; return; }
      const { instruction, street, index, modifier, arrived } = cue;
      const metres = arrived ? 'Arrived' : distance(cue.distance);
      if (primary.textContent !== metres) primary.textContent = metres;
      if (previous !== index) {
        hush();
        const glyph = turnGlyph(cue);
        shape.setAttribute('d', paths[glyph]);
        arrow.style.transform = /left/.test(modifier) && ['right', 'slight', 'sharp'].includes(glyph) ? 'scaleX(-1)' : '';
        const label = [arrived ? '' : instruction, street].filter(Boolean).join(' · ');
        secondary.textContent = label;
        panel.title = label;
        // The summary already has its own live region at the finish.
        status.textContent = panel.hidden ? '' : (inspecting ? 'You · ' : '') + metres + ' · ' + label;
        previous = index;
      }
      speak(cue);
    },
    reset() { previous = announced = null; hush(); },
    stop() {
      hush();
      if (synth) synth.removeEventListener?.('voiceschanged', voices);
      document.removeEventListener('visibilitychange', hide);
      panel.remove();
      status.remove();
    },
  };
}

// A screen lock only applies to this visible preview. Hidden frames never acquire one.
export function keepScreenAwake() {
  const policy = document.permissionsPolicy ?? document.featurePolicy;
  if (!navigator.wakeLock?.request || policy?.allowsFeature?.('screen-wake-lock') === false) return () => {};
  let lock, pending, ended = false;
  function release() {
    lock?.release().catch(() => {});
    lock = null;
  }
  async function sync() {
    if (document.hidden || ended) return release();
    if (pending || lock && !lock.released) return;
    pending = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (document.hidden || ended) release();
    } catch { /* The embedding host or power policy may disallow a wake lock. */ }
    finally { pending = false; }
  }
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => { ended = true; document.removeEventListener('visibilitychange', sync); release(); };
}
