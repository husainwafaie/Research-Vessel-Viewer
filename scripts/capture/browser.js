// Frame-exact capture for the running dev app (README stills and demo clip).
//
// Load from the browser console on the dev server:
//   const cap = await import('/scripts/capture/browser.js');
//
// cap.freeze() takes over requestAnimationFrame and performance.now, so time
// only advances when cap.step() is called: every frame is rendered at an
// exact 1/fps interval however slowly it is captured, and a clip plays back
// smoothly. Frames are read from the WebGL canvas in the same task they are
// drawn (no preserveDrawingBuffer needed), so the HTML UI is never in them.
// cap.save() posts a frame to server.mjs, which writes it to disk.

const realRaf = window.requestAnimationFrame.bind(window);
const realCancel = window.cancelAnimationFrame.bind(window);
const realNow = performance.now.bind(performance);

let queue = new Map();
let nextId = 1;
let virtualNow = 0;

export async function freeze() {
  virtualNow = realNow();
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => queue.delete(id);
  performance.now = () => virtualNow;
  // The render loop's next frame was already booked with the real rAF; wait
  // for it to run and re-book itself here, or the first steps run nothing
  while (queue.size === 0) await new Promise((r) => setTimeout(r, 16));
}

export function thaw() {
  window.requestAnimationFrame = realRaf;
  window.cancelAnimationFrame = realCancel;
  performance.now = realNow;
  const pending = [...queue.values()];
  queue = new Map();
  pending.forEach((cb) => realRaf(cb));
}

/** Advance virtual time by dtMs and run one frame of every rAF callback. */
export function step(dtMs) {
  virtualNow += dtMs;
  const callbacks = [...queue.values()];
  queue = new Map();
  callbacks.forEach((cb) => cb(virtualNow));
}

function sceneCanvas() {
  return [...document.querySelectorAll('canvas')].sort(
    (a, b) => b.width * b.height - a.width * a.height,
  )[0];
}

/** Must run in the same task as the frame's draw (i.e. right after step). */
export function grab(type = 'image/png', quality) {
  return sceneCanvas().toDataURL(type, quality);
}

export async function save(name, dataUrl) {
  const res = await fetch(`http://127.0.0.1:5199/${encodeURIComponent(name)}`, {
    method: 'POST',
    body: dataUrl,
  });
  if (!res.ok) throw new Error(`save ${name}: ${res.status}`);
}

// Store updates are synchronous but React commits them in a later task:
// yield between frames so camera targets and mode switches take effect
const yieldToReact = () => new Promise((r) => setTimeout(r, 0));

/** Let the scene settle for `seconds` of virtual time without capturing. */
export async function settle(seconds, fps = 30) {
  for (let i = 0; i < seconds * fps; i++) {
    step(1000 / fps);
    await yieldToReact();
  }
}

/**
 * Record `seconds` of footage at `fps`. `onFrame(i, t)` runs before each
 * frame (cue camera moves there); frames are saved as <prefix>NNNN.jpg.
 */
export async function record({ seconds, fps = 30, prefix = 'frame', onFrame, quality = 0.92 }) {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    onFrame?.(i, i / fps);
    step(1000 / fps);
    const data = grab('image/jpeg', quality);
    await save(`${prefix}${String(i).padStart(4, '0')}.jpg`, data);
  }
  return frames;
}
