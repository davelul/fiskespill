// Exercise the real sea material and its wind frame. Start a static server at
// the project root, then run node tools/watercheck.js [url] with Playwright.
const { chromium } = require('playwright');

async function check() {
  T.manual();
  const { Sea } = await import('/src/render/water.js');
  const { Surf } = await import('/src/world/surf.js');
  const { WORLD_U } = await import('/src/render/materials.js');
  const { Fx } = await import('/src/render/fx.js');
  const { HullFloat } = await import('/src/world/ship.js');
  const { Scene } = await import('three');
  const { ZONES } = await import('/src/data/zones.js');
  const { gfx, weather } = game;
  const sea = new Sea(), u = sea.uniforms;
  const expect = (test, why) => { if (!test) throw Error(why); };

  // A turn far out at sea used to send the whole surface racing around
  // the origin. The point under the view must keep its texture coordinates.
  const x = 17845, z = -5200, dt = 1 / 60;
  const frame = u.uShortFrame.value, phase = u.uShortPhase.value;
  const along = () => x * frame.x + z * frame.y + frame.z;
  const across = () => z * frame.x - x * frame.y + frame.w;
  sea.follow(x, z);
  sea.time = 3599;
  sea.update(0);
  const a = along(), b = across();
  for (let i = 0; i < 60 * 100; i++) {
    sea.setWind(0.6 + Math.min(1.3, i * dt * 0.08));
    const prev = phase.toArray();
    sea.update(dt);
    expect(Math.hypot(along() - a, across() - b) < 1e-6, 'Wind turn moved the centre of the view');
    phase.toArray().forEach((v, j) => {
      const advance = (v - prev[j] + 1) % 1;
      expect(advance > 0 && advance < 0.004, 'Short-wave phase jumped or stalled');
    });
  }
  expect(Math.abs(sea.shortDir - 1.9) < 0.001, 'Short waves never aligned with the wind');

  // Compare the exact same stationary surface with and without the sun
  // reflection. The orthographic camera should see distinct, local glints.
  gfx.scene.add(sea.mesh);
  game.sea.mesh.visible = false;
  gfx.viewHTarget = 28;
  gfx.follow(x, 0, z, 0, true);
  gfx.updateCamera();
  const zone = ZONES[1];
  weather.forced = 'clear';
  weather.set('clear', true);
  weather.update(0, zone, 13);
  weather.apply(gfx, sea, 0, 0, zone.air);
  sea.setPalette(zone.pal);
  sea.amp = zone.wave * weather.p.wave;
  sea.update(0);
  sea.updateWake(gfx.renderer);
  u.uPix.value = gfx.texel;
  u.uViewDir.value.copy(gfx.viewDir);
  const gl = gfx.renderer.getContext();
  function render(glitter) {
    u.uTune.value.x = glitter;
    gfx.render(sea.time);
    const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
  const day = render(0.5), matte = render(-0.7 / 0.6);
  let bright = 0;
  for (let i = 0; i < day.length; i += 4) if (day[i] > matte[i] + 60) bright++;
  const fraction = 4 * bright / day.length;
  expect(fraction > 0.0001 && fraction < 0.1, 'Missing or excessive glints at noon');
  // A water-only frame should keep its colour even at an absurdly coarse
  // palette. This catches screen-door patterns added after water shading.
  gfx.post.uniforms.uLevels.value = 3;
  const coarse = render(0.5);
  let changed = 0;
  for (let i = 0; i < day.length; i += 4) {
    if (Math.abs(day[i + 1] - coarse[i + 1]) > 2) changed++;
    expect(coarse[i + 3] === 255, 'Water mask leaked into output alpha');
  }
  expect(changed < day.length / 400, 'Land dithering leaked onto the sea');

  // The optional chunky scale must also resolve to opaque colour.
  gfx.forceScale = 2;
  gfx.resize();
  u.uPix.value = gfx.texel;
  const scaled = render(0.5);
  expect(!gfx.directOut && scaled.some((v, i) => i % 4 === 1 && v > 70), 'Missing upscaled sea');
  for (let i = 3; i < scaled.length; i += 4) expect(scaled[i] === 255, 'Upscaled water is transparent');

  // The cutter should react promptly to the difference in water level
  // between her sides, including with the waves approaching obliquely.
  const hull = new HullFloat().size(8.6, 3.4);
  hull.place(sea, x, z, 0.35);
  let deviation = 0, target = 0;
  for (let i = 0; i < 1200; i++) {
    sea.update(dt);
    hull.step(sea, dt, x, z, 0.35);
    deviation += (hull.roll - hull.tR) ** 2;
    target += hull.tR ** 2;
  }
  const rollError = Math.sqrt(deviation / target);
  expect(rollError < 0.4, 'Cutter lost sync with passing waves');

  // The wall material and spray must read the same waves as the boat.
  expect(u.uWaveA.value.length === sea.waves.length, 'Wave count mismatch');
  for (const key of ['uCoast', 'uCoastC', 'uWaveA', 'uWaveB', 'uSwash']) {
    expect(u[key] === WORLD_U[key], 'Unshared wall uniform ' + key);
  }
  expect(u.uSwash.value.z === sea.runUp && u.uSwash.value.w === u.uHrms.value, 'Run-up mismatch');

  // A short masonry face with three sides on land and timber next to it.
  // A falling crest should trigger a single spray at the top of the sheet.
  let level = 0;
  const wall = { x: 0, z: 0, hx: 1, hz: 1 };
  const jetty = { x: 4, z: 0, hx: 1, hz: 1, noSurf: true };
  sea.quays = [wall, jetty];
  sea.follow(0, 0);
  const [stone, timber] = u.uQuay.value;
  expect(stone.w === wall.hz && timber.w === -jetty.hz, 'Ripple simulation blocked by timber');
  const world = { boxes: [wall, jetty], colliders: [], isles: [], collide: (x, z) => z < 2 };
  const flat = { runUp: 1, amp: 0.15, uniforms: u, height: () => level, rest: () => level,
    sample: (x, z, out) => Object.assign(out, { h: level, sx: 0, sz: 0 }) };
  const fx = new Fx(new Scene(), flat), surf = new Surf(world, flat, fx);
  const dry = { wind: 0, windDir: 0, p: { rain: 0, snow: 0 } };
  const advance = n => { for (let i = 0; i < n; i++) surf.update(dt, 0, 0, dry); };
  advance(120);
  expect(surf.sites.length === 1 && surf.sites[0].z === 1, 'Spray on timber or land');
  level = u.uHrms.value * 1.8;
  advance(4);
  expect(!fx.spray.items.length, 'Spray before the crest');
  level *= 0.96;
  advance(12);
  expect(fx.foam.items.length === 1 && fx.spray.items.length > 0, 'Wrong wall impact');
  expect(fx.spray.items.every(p => p.y > level + 0.65), 'Spray missed the climbing water');

  // Follow one streak all the way to the expanding ring at its endpoint.
  fx.rainN = 2;
  Object.assign(fx.drops[0], { x: 0, y: 0.012, z: 0, v: 1 });
  Object.assign(fx.drops[1], { x: 0.95, y: 0.012, z: -0.95, v: 1 });
  fx.update(dt, wall, { ...dry, rainNow: 1 }, { camera: gfx.camera });
  expect(fx.impacts.items.length === 1, 'Off-screen rain consumed the ripple budget');
  const hit = fx.impacts.items[0], line = fx.rain.geometry.attributes.position;
  expect(hit && Math.hypot(hit.x - line.getX(0), hit.z - line.getZ(0), level - line.getY(0)) < 1e-5, 'Rain missed its ring');
  for (let i = 0; i < 40; i++) fx.update(dt, wall, dry);
  expect(!fx.impacts.mesh.count, 'Rain rings did not fade');
  return { bright, pixels: day.length / 4, changed, rollError };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 720, height: 405 } });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => { if (msg.type() === 'error' && msg.text().includes('Shader Error')) errors.push(msg.text()); });
    await page.goto(process.argv[2] || 'http://127.0.0.1:3000/');
    await page.waitForFunction(() => window.game?.panels.titleEl, null, { timeout: 60000 });
    await require('./testkit.js')(page);
    const result = await page.evaluate(check);
    if (errors.length) throw Error(errors.join('\n'));
    console.log('Water checks passed', result);
  } finally { await browser.close(); }
})();
