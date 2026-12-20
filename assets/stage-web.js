(() => {
  const canvas = document.querySelector(".stage-web");
  if (!canvas) return;
  let context;
  let glow;
  // Paint the specular points once and reuse them at each bright junction.
  function makeGlow() {
    const stamp = document.createElement("canvas");
    stamp.width = stamp.height = 48;
    const paint = stamp.getContext("2d");
    if (!paint) return null;
    const falloff = paint.createRadialGradient(24, 24, 0, 24, 24, 24);
    falloff.addColorStop(0, "#edfbff");
    falloff.addColorStop(.09, "#94daffdb");
    falloff.addColorStop(.27, "#468cff78");
    falloff.addColorStop(1, "#2147fa00");
    paint.fillStyle = falloff;
    paint.fillRect(0, 0, 48, 48);
    return stamp;
  }


  const stage = canvas.closest(".logo-stage");
  const intro = stage.closest(".stage-intro");
  const desktop = matchMedia("(min-width: 768px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const mark = stage.querySelector(".metal-mark");
  const pulseDuration = 910;
  let width = 0;
  let height = 0;
  let knots = [];
  let threads = [];
  let pointerSample;
  let pointer;
  let attractionCenter;
  let lastPointerMove = -Infinity;
  let nextFrame = 0;
  let lastTime = 0;
  let pulseStart;
  let driftTime = 0;
  let orbit;
  let dust = [];
  let sparks = [];
  let orbitAngle = -.4;
  let inView = false;

  function makeNetwork() {
    // A fixed seed keeps the composition stable between visits and resizes.
    let seed = 64271;
    function random() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    const columns = 12;
    const rows = 8;
    knots = [];
    threads = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const u = ((column + random()) / columns) * 1.08 - .04;
        const v = ((row + random()) / rows) * 1.12 - .06;
        const distanceFromMark = Math.min(1, Math.hypot((u - .52) * 3.2, (v - .44) * 2.7));
        if (random() < .11 + (1 - distanceFromMark) * .45) continue;
        const x = u * width;
        const y = v * height;
        knots.push({
          x, y, restX: x, restY: y, light: 0,
          neighbors: [], ripple: 0, velocity: 0,
          pinned: u < 0 || u > 1 || v < 0 || v > 1,
          tint: .45 + distanceFromMark * .55,
          depth: .5 + .5 * Math.sin(u * 8 - v * 4) * Math.cos(v * 5 + u),
          driftPhase: 3.2 * u + 2.4 * v,
          phase: .63 * u + .37 * (1 - v),
          size: .45 + random() * .65,
        });
      }
    }

    // Keep the distant stars sparse and stationary relative to the moving mesh.
    dust = Array.from({ length: Math.min(340, Math.round(width * height / 4200)) }, () => ({
      x: random() * width,
      y: random() * height,
      radius: .45 + random() * .85,
      brightness: .15 + random() * .5,
    }));
    sparks = [];
    for (const [x, y, bearing] of [[.4, .7, 2.54], [.83, .58, -.24], [.43, .34, -2.42]]) {
      for (let i = 0; i < 7; i++) {
        const angle = bearing + (random() - .5) * 1.5;
        const speed = .055 + random() * .255;
        sparks.push({ x, y, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed,
          lifetime: .27 + random() * .42 });
      }
    }

    const pairs = new Set();
    const limit = Math.hypot(width / columns, height / rows) * 1.95;
    for (const [index, from] of knots.entries()) {
      const neighbors = knots.map((to, other) => ({
        to, other, distance: Math.hypot(from.x - to.x, from.y - to.y),
      })).filter(({ other, distance }) => other !== index && distance < limit)
        .sort((a, b) => a.distance - b.distance);
      const count = random() < .42 ? 3 : 2;
      for (const { to, other } of neighbors.slice(0, count)) {
        const key = index < other ? `${index}:${other}` : `${other}:${index}`;
        if (pairs.has(key)) continue;
        pairs.add(key);
        from.neighbors.push(to);
        to.neighbors.push(from);
        const depth = (from.depth + to.depth) * .5;
        threads.push({
          lineWidth: .62 + depth * .54,
          from, to, bend: (random() - .5) * .18,
          alpha: (.085 + random() * .115) * (from.tint + to.tint) * .5 * (.74 + depth * .55),
        });
      }
    }
  }

  function resize() {
    cancelAnimationFrame(nextFrame);
    nextFrame = lastTime = 0;
    pointerSample = pointer = attractionCenter = undefined;
    pulseStart = undefined;
    if (!desktop.matches) return;

    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;

    context ??= canvas.getContext("2d");
    if (!context) return;
    glow ??= makeGlow();

    const pixelRatio = Math.min(window.devicePixelRatio, 1.25);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const box = stage.querySelector(".metal-pointer-frame").getBoundingClientRect();
    const bounds = stage.getBoundingClientRect();
    orbit = {
      x: box.left - bounds.left + box.width / 2,
      y: box.top - bounds.top + box.width * .464,
      scale: box.width,
    };
    makeNetwork();
    queueDraw();
  }

  function drawOrbit(step, pulse) {
    if (!glow || !orbit.scale) return;
    orbitAngle += step * (.00026 + pulse * .00053);
    context.save();
    context.translate(orbit.x, orbit.y);
    context.rotate(-24 * Math.PI / 180);
    const major = orbit.scale * .595;
    const minor = orbit.scale * .258;
    // Two opposite lights travel along the same ellipse as the stationary orbital rim.
    for (const angle of [orbitAngle, orbitAngle + Math.PI]) {
      context.lineWidth = 1.45 + pulse;
      context.strokeStyle = "#a8dcff";
      for (let i = 0; i < 10; i++) {
        const end = angle - i * .047;
        context.globalAlpha = (.52 + pulse * .4) * (1 - i / 10) ** 2;
        context.beginPath();
        context.ellipse(0, 0, major, minor, 0, end - .05, end);
        context.stroke();
      }
      const x = Math.cos(angle) * major;
      const y = Math.sin(angle) * minor;
      const r = orbit.scale * (.062 + pulse * .035);
      context.globalAlpha = .61 + .13 * pulse;
      context.drawImage(glow, x - r, y - r, r * 2, r * 2);
      context.drawImage(glow, x - r * 1.7, y - 2, r * 3.4, 4);
    }
    context.restore();
  }

  function drawSparks(progress) {
    const box = orbit.scale;
    context.save();
    context.translate(orbit.x - box / 2, orbit.y - box * .464);
    context.strokeStyle = "#d8efff";
    for (const particle of sparks) {
      const t = progress / particle.lifetime;
      if (t >= 1) continue;
      const distance = t * (2 - t);
      const x = box * (particle.x + particle.dx * distance);
      const y = box * (particle.y * .901 + particle.dy * distance + .035 * t * t);
      context.globalAlpha = .68 * (1 - t) ** 1.5;
      context.lineWidth = 1.6 - t;
      const trail = box * .13 * (1 - t);
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x - particle.dx * trail, y - particle.dy * trail);
      context.stroke();
    }
    context.restore();
  }

  function draw(time) {
    nextFrame = 0;
    if (!desktop.matches || !context || !knots.length) return;

    const elapsed = lastTime ? time - lastTime : 16;
    const atContact = pulseStart !== undefined && time < pulseStart + pulseDuration;
    if ((atContact || time - lastPointerMove > 750) && elapsed < 31 && lastTime) {
      queueDraw();
      return;
    }
    // Read layout once per draw and use the latest pointer sample.
    if (pointerSample) {
      const bounds = stage.getBoundingClientRect();
      const x = pointerSample.x - bounds.left;
      const y = pointerSample.y - bounds.top;
      if (x >= 0 && x <= bounds.width && y >= 0 && y <= bounds.height) {
        pointer = { x, y };
      } else {
        release();
      }
    }
    const step = Math.min(36, elapsed);
    const ease = 1 - Math.exp(-step / (pointer ? 145 : 245));
    let cursorSpeed = 0;
    if (pointer) {
      attractionCenter ??= { ...pointer };
      const follow = 1 - Math.exp(-step / 90);
      cursorSpeed = Math.min(1, Math.hypot(pointer.x - attractionCenter.x, pointer.y - attractionCenter.y) / 65);
      attractionCenter.x += (pointer.x - attractionCenter.x) * follow;
      attractionCenter.y += (pointer.y - attractionCenter.y) * follow;
    }
    const reach = Math.min(260, Math.max(165, width * .18));
    driftTime += step / 1000;
    for (const knot of knots) {
      const amplitude = knot.pinned ? 0 : (10 + 16 * knot.depth) * knot.tint;
      const phaseTime = driftTime * (.78 + .46 * knot.depth);
      const baseX = knot.restX + amplitude * Math.sin(phaseTime * .17 + knot.driftPhase);
      const baseY = knot.restY + amplitude * .72 * Math.cos(phaseTime * .14 - knot.driftPhase);
      const dx = pointer ? attractionCenter.x - baseX : 0;
      const dy = pointer ? attractionCenter.y - baseY : 0;
      const nearby = pointer ? Math.max(0, 1 - Math.hypot(dx, dy) / reach) : 0;
      const pull = knot.pinned ? 0 : nearby * nearby * (.49 + .56 * knot.depth);
      knot.x += (baseX + dx * pull - knot.x) * ease;
      knot.y += (baseY + dy * pull - knot.y) * ease;
      knot.light += (nearby - knot.light) * ease;

      // Read all displacements before advancing the wave across the graph.
      let tension = 0;
      for (const neighbor of knot.neighbors) tension += neighbor.ripple - knot.ripple;
      const drive = 680 * cursorSpeed * nearby * nearby;
      const acceleration = drive + 95 * tension / Math.max(1, knot.neighbors.length)
        - 32 * knot.ripple - 7.2 * knot.velocity;
      if (!knot.pinned) knot.velocity += acceleration * step / 1000;
    }
    for (const knot of knots) {
      knot.ripple += knot.velocity * step / 1000;
    }

    const progress = pulseStart === undefined ? 1 : Math.min(1, Math.max(0, (time - pulseStart) / pulseDuration));
    const sweeping = progress > 0 && progress < 1;
    const pulseStrength = sweeping ? Math.sin(Math.PI * Math.max(0, progress)) : 0;

    context.clearRect(0, 0, width, height);
    context.lineCap = "round";
    context.fillStyle = "#b1d3ff";
    for (const point of dust) {
      context.globalAlpha = point.brightness;
      context.fillRect(point.x, point.y, point.radius, point.radius);
    }
    context.globalAlpha = 1;
    drawOrbit(step, pulseStrength);
    if (sweeping) drawSparks(progress);
    // A single moving light cuts across every curve in the same coordinate space.
    let pulse;
    const pulsePath = sweeping ? new Path2D() : null;
    if (sweeping) {
      const gx = .63 / width;
      const gy = -.37 / height;
      const norm = gx * gx + gy * gy;
      const start = progress - .37 - .115;
      const end = progress - .37 + .045;
      pulse = context.createLinearGradient(gx * start / norm, gy * start / norm,
        gx * end / norm, gy * end / norm);
      for (const [stop, strength] of [[0, 0], [.38, .09], [.69, .48], [.78, .34], [1, 0]]) {
        pulse.addColorStop(stop, `rgba(223, 234, 246, ${strength * pulseStrength})`);
      }
    }
    for (const { from, to, bend, alpha, lineWidth } of threads) {
      const brightness = alpha + (from.light + to.light) * .14;
      context.beginPath();
      context.moveTo(from.x, from.y);
      const midX = (from.x + to.x) * .5;
      const midY = (from.y + to.y) * .5;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const rippleBend = (from.ripple + to.ripple) * .5 / Math.max(1, Math.hypot(dx, dy));
      const controlX = midX - dy * (bend + rippleBend);
      const controlY = midY + dx * (bend + rippleBend);
      context.quadraticCurveTo(controlX, controlY, to.x, to.y);
      context.lineWidth = lineWidth;
      context.strokeStyle = `rgba(119, 168, 255, ${brightness})`;
      context.stroke();
      if (pulsePath) {
        pulsePath.moveTo(from.x, from.y);
        pulsePath.quadraticCurveTo(controlX, controlY, to.x, to.y);
      }
    }
    if (pulsePath) {
      context.strokeStyle = pulse;
      context.lineWidth = 3.6;
      context.globalAlpha = .16;
      context.stroke(pulsePath);
      context.globalAlpha = 1;
      context.lineWidth = 1.25;
      context.stroke(pulsePath);
    }

    for (let index = 0; index < knots.length; index += 2) {
      const knot = knots[index];
      const glint = pulseStrength * Math.max(0, 1 - Math.abs(knot.phase - progress) / .105);
      const brightness = Math.min(.95, (.15 + knot.light * .45) * knot.tint + glint * .49);
      if (glow && (knot.size > .84 || knot.light > .15 || glint > .1)) {
        const radius = 8 * knot.size + knot.light * 10 + glint * 12;
        context.globalAlpha = Math.min(1, .43 * knot.tint + .56 * glint + knot.light);
        context.drawImage(glow, knot.x - radius, knot.y - radius, radius * 2, radius * 2);
        context.globalAlpha = 1;
      }
      context.fillStyle = `rgba(226, 232, 241, ${brightness})`;
      context.beginPath();
      context.arc(knot.x, knot.y, knot.size + knot.light * .8 + glint, 0, Math.PI * 2);
      context.fill();
    }

    lastTime = time;
    queueDraw();
  }

  function queueDraw() {
    if (inView && !document.hidden && desktop.matches && !nextFrame) nextFrame = requestAnimationFrame(draw);
  }

  function release() {
    if (!pointerSample) return;
    pointerSample = pointer = attractionCenter = undefined;
    queueDraw();
  }

  intro.addEventListener("pointermove", (event) => {
    if (!desktop.matches || event.pointerType !== "mouse") return;

    pointerSample = { x: event.clientX, y: event.clientY };
    lastPointerMove = performance.now();
    queueDraw();
  }, { passive: true });
  mark.addEventListener("animationstart", (event) => {
    if (!desktop.matches || event.animationName !== "contact-glow") return;
    pulseStart = performance.now();
    queueDraw();
  });
  intro.addEventListener("pointerleave", release);
  intro.addEventListener("pointercancel", release);
  window.addEventListener("blur", release);
  desktop.addEventListener("change", resize);
  function syncPlayback() {
    if (inView && !document.hidden) {
      queueDraw();
    } else {
      cancelAnimationFrame(nextFrame);
      nextFrame = lastTime = 0;
      pointerSample = pointer = attractionCenter = undefined;
    }
  }
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    syncPlayback();
  }).observe(stage);
  document.addEventListener("visibilitychange", syncPlayback);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  observer.observe(stage.querySelector(".stage-lockup"));
  resize();
})();
