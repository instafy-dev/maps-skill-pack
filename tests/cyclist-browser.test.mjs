// Verify the projected rider in a real canvas without loading a map or asking for GPS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createStaticServer, launchChromium, listen, loadPlaywright } from '../skills/interactive-map/scripts/lib/cmd-serve.mjs';

const pw = await loadPlaywright().catch(() => null);

test('the cyclist pedals by distance, steers in the requested direction and stays inside the marker', {
  skip: pw ? false : 'Playwright not found (set UW_PLAYWRIGHT)', timeout: 30000,
}, async t => {
  const server = createStaticServer(path.resolve(import.meta.dirname, '../skills/interactive-map/starter'));
  const port = await listen(server, 0, '127.0.0.1');
  t.after(() => server.close());
  const browser = await launchChromium(pw);
  t.after(() => browser.close());
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.route('**/preview', r => r.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.goto('http://127.0.0.1:' + port + '/preview');

  const result = await page.evaluate(async () => {
    const { createCyclist } = await import('/engine/cyclist.mjs');
    const { el, draw, destroy } = createCyclist();
    document.body.append(el);
    const { width, height, offsetWidth, offsetHeight } = el;
    const pointer = getComputedStyle(el).pointerEvents;
    const ctx = el.getContext('2d');
    const pose = opts => {
      draw(opts);
      return ctx.getImageData(0, 0, width, height).data;
    };
    let clipped = false;
    function centre(lean, yaw) {
      const pixels = pose({ metres: 1, lean, yaw, dark: true });
      let sum = 0, count = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (pixels[4 * (y * width + x) + 3] < 20) continue;
        if (!x || x === width - 1 || !y || y === height - 1) clipped = true;
        sum += x / width;
        count++;
      }
      return sum / count;
    }
    const left = centre(-1, -1), right = centre(1, 1), straight = centre(0, 0);
    // The first canvas readbacks can switch Chromium to software rendering.
    // Compare the lower half after those reads so antialiasing isn't mistaken for motion.
    const legs = metres => pose({ metres }).subarray(2 * width * height);
    const start = legs(0), next = legs(2.8), back = legs(0);
    destroy();
    draw({ metres: 42 });
    const changed = pixels => start.filter((v, i) => Math.abs(v - pixels[i]) > 50).length / start.length;
    return { pedalling: changed(next), rewound: changed(back), clipped, left, right, straight, pointer,
      offsetWidth, offsetHeight, released: !el.isConnected && !el.width && !el.height };
  });
  assert.deepEqual([result.offsetWidth, result.offsetHeight, result.pointer], [56, 76, 'none']);
  assert.ok(result.pedalling > .02, 'pedal movement is visible');
  assert.ok(result.rewound < .005, 'seeking to a previous distance restores the same pose');
  assert.ok(result.left < .4 && result.right > .6 && Math.abs(result.straight - .5) < .04);
  assert.equal(result.clipped, false);
  assert.ok(result.released);
});
