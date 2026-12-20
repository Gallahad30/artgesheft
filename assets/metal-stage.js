// Optional desktop renderer. The CSS assembly also runs the timeline and supplies
// the original outlines for hit testing if the graphics context is unavailable.
(() => {
  const mark = document.querySelector(".metal-mark");
  const source = document.querySelector("#metal-renderer");
  if (!source || !mark?.getAnimations || !window.IntersectionObserver || !window.ResizeObserver) return;
  const frame = mark.parentElement;
  const motion = matchMedia(source.media);
  const canvas = document.createElement("canvas");
  canvas.className = "metal-depth";
  const gl = canvas.getContext("webgl2", {
    alpha: true, antialias: true, depth: true, failIfMajorPerformanceCaveat: true,
    powerPreference: "low-power",
  });
  if (!gl) return;

  const { sin, cos, PI } = Math;
  const profiles = JSON.parse(mark.dataset.profiles);
  const blades = [
    { name: "left", pivot: [122, 302], offset: [-125, 25, -98], angle: [25, 55, -34] },
    { name: "top", pivot: [332, 137], offset: [117, -48, -192], angle: [-26, -53, 30] },
    { name: "bottom", pivot: [380, 360], offset: [109, 76, -148], angle: [32, -49, 21] },
  ];

  // The two cubic rails per blade also define the offline Blender render.
  function rail(points) {
    const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let split = 1;
    if (points.length === 7) {
      const left = distance(points[2], points[3]);
      split = left / (left + distance(points[3], points[4]));
    }
    return (t) => {
      const p = t <= split ? 0 : 3;
      const v = p ? (t - split) / (1 - split) : t / split;
      const u = 1 - v;
      const axis = (i) => u ** 3 * points[p][i] + 3 * u * u * v * points[p + 1][i] +
        3 * u * v * v * points[p + 2][i] + v ** 3 * points[p + 3][i];
      return [axis(0), axis(1)];
    };
  }

  function makeBlade([a, b, tilt, phase, cut]) {
    const inner = rail(a);
    const outer = rail(b);
    const [notch, dx, dy] = cut;
    const rows = 84, cols = 44;
    const vertices = [];
    const indices = [];
    // Use a finer pitch around the chamfer. All distances are in logo units.
    for (let i = 0; i <= rows; i++) {
      const along = (1 - cos(PI * i / rows)) * .5;
      for (let j = 0; j <= cols; j++) {
        const across = (1 - cos(PI * j / cols)) * .5;
        // Map the square corner to a circular arc without collapsing triangles.
        const end = Math.max(0, 1 - Math.min(along, 1 - along) * 63);
        const side = Math.max(0, 1 - Math.min(across, 1 - across) * 28);
        const t = along + Math.sign(.5 - along) * end * (1 - Math.sqrt(1 - side * side / 2)) / 63;
        const u = across + Math.sign(.5 - across) * side * (1 - Math.sqrt(1 - end * end / 2)) / 28;
        const [ax, ay] = inner(t), [bx, by] = outer(t);
        const taper = Math.min(u / notch, (1 - u) / (1 - notch)) * (1 - t) ** 5;
        const x = ax + u * (bx - ax) + dx * taper - 278;
        const y = ay + u * (by - ay) + dy * taper - 113;
        const edge = Math.min(2.25 * along, 2.25 * (1 - along), across, 1 - across);
        const rim = Math.max(0, 1 - edge / .0365);
        const z = 18 * sin(PI * t + phase * .87) +
          (u - .5) * (84 * tilt + 31 * (t - .5)) + 5.8 * sin(PI * u) - 3.7 * rim ** 1.38;
        // Position, normal, amount of bevel, wall flag, distance down the wall.
        vertices.push(x, y, z, 0, 0, 0, rim, 0, 0);
        if (i && j) {
          const k = i * (cols + 1) + j;
          indices.push(k - cols - 2, k - 1, k, k - cols - 2, k, k - cols - 1);
        }
      }
    }

    const at = (i, j) => 9 * (i * (cols + 1) + j);
    function tangent(start, end) {
      return [vertices[end] - vertices[start], vertices[end + 1] - vertices[start + 1],
        vertices[end + 2] - vertices[start + 2]];
    }
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= cols; j++) {
        const [ux, uy, uz] = tangent(at(Math.max(i - 1, 0), j), at(Math.min(i + 1, rows), j));
        const [vx, vy, vz] = tangent(at(i, Math.max(j - 1, 0)), at(i, Math.min(j + 1, cols)));
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        const scale = Math.sign(z) / Math.hypot(x, y, z);
        const n = at(i, j) + 3;
        vertices[n] = x * scale;
        vertices[n + 1] = y * scale;
        vertices[n + 2] = z * scale;
      }
    }

    // Sweep a solid 17-unit side cut around the face. Duplicate corner normals
    // so the cut ends reflect independently from the long curved edges.
    function wall(count, offset) {
      const base = vertices.length / 9;
      for (let i = 0; i <= count; i++) {
        const p = offset(i);
        const [tx, ty] = tangent(offset(Math.max(0, i - 1)), offset(Math.min(count, i + 1)));
        const length = Math.hypot(tx, ty);
        for (const depth of [0, 17]) {
          vertices.push(vertices[p], vertices[p + 1], vertices[p + 2] - depth,
            ty / length, -tx / length, 0, 0, 1, depth);
        }
        if (i) {
          const k = base + i * 2;
          indices.push(k - 2, k - 1, k, k - 1, k + 1, k);
        }
      }
    }
    wall(rows, i => at(i, 0));
    wall(cols, j => at(rows, j));
    wall(rows, i => at(rows - i, cols));
    wall(cols, j => at(0, cols - j));

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12);
    }
    return { vao, count: indices.length };
  }

  const vertex = `#version 300 es
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 bevel;
    uniform mat3 rotation;
    uniform vec2 pivot;
    uniform vec3 travel;
    uniform float flight;
    out vec3 surface;
    out vec3 local;
    out vec3 edge;
    out vec3 projected;
    void main() {
      vec3 centre = vec3(pivot, 0.);
      vec3 position = rotation * (point - centre) * (1. - .19 * flight) + centre + travel;
      // A long lens becomes orthographic at rest to register the original silhouette.
      float w = 1. - (position.z * flight) / 1250.;
      projected = vec3(position.xy - vec2(258.,232.5), w);
      gl_Position = vec4(projected.xy * vec2(2./722.4, -2./651.), -position.z / 700., w);
      surface = rotation * normal;
      local = point;
      edge = bevel;
    }
  `;
  const fragment = `#version 300 es
    precision highp float;
    in vec3 surface;
    in vec3 local;
    in vec3 edge;
    in vec3 projected;
    uniform float flight;
    uniform vec3 light;
    uniform float polish;
    uniform sampler2D grain;
    out vec4 color;

    float strip(float distance, float width) {
      float t = distance / width;
      return exp(-t * t);
    }

    void main() {
      vec3 n = normalize(surface);
      if (n.z < 0.) n = -n;
      vec2 screen = projected.xy / projected.z;
      vec2 uv = screen / vec2(516.,465.) + .5;
      vec3 view = normalize(vec3(-screen / 1750., 1.));
      vec3 r = reflect(-view, n);
      float rim = smoothstep(.01, .85, edge.x);
      vec3 silver = vec3(.921, .956, 1.);
      vec2 brush = vec2(local.x + .035 * local.y, local.y - .035 * local.x);
      float fine = texture(grain, brush * vec2(.00049, .0051)).r - .5;
      float satin = texture(grain, brush * vec2(.00016, .00165)).r - .5;
      float marks = .162 * fine + .052 * satin;
      vec2 delta = uv - light.xy;
      float proximity = light.z * strip(length(delta), .34);

      // A broad overhead diffuser and a narrow return in the darker side of the studio.
      vec2 field = r.xy + (uv - .5) * .58 - proximity * delta * .48;
      float key = field.y + .39 * field.x;
      float fill = field.x - .44 * field.y;
      float box = smoothstep(-.8, -.29, key) * (1. - smoothstep(-.225, .085, key));
      float panel = strip(key + .186, .12) * strip(fill + .18, .54);
      vec3 metal = vec3(.058, .064, .076) + silver * (.042 + .05 * (fill + .38));
      metal += vec3(.69, .71, .74) * box + vec3(.59) * panel;
      metal += vec3(.28, .35, .43) * strip(fill - .73, .21);
      metal += .33 * silver * strip(fill - .82, .083) * strip(key - .31, .42);
      metal += vec3(.256, .307, .372) * strip(key - .505, .185) * strip(fill, .91);
      metal += flight * silver * (.46 * strip(r.z + .28, .24) + .056);

      // Widen and attenuate the edge specular as it turns nearly edge-on.
      float width = max(.17, .58 * fwidth(edge.x));
      float lip = .17 / width * strip(edge.x - .8, width);
      float reflected = strip(key - .49, .31) + .49 * strip(fill + .74, .31);
      metal = mix(metal, silver * (.053 + .56 * reflected), smoothstep(.02,.52,edge.x));
      metal += silver * lip * (.45 + .82 * strip(key + .36, .44) + .63 * reflected);
      if (edge.y > .5) {
        float cut = edge.z;
        float grooves = texture(grain, vec2((local.x + local.y) * .0006, cut * .005)).r;
        float spread = clamp(fwidth(cut), 1., 6.);
        float lips = (strip(cut - 1.2, spread) + .62 * strip(cut - 15.7, spread)) / spread;
        metal = metal * (.25 + .35 * grooves) + silver * (.045 + .87 * lips);
      }
      metal *= (1. + marks) * (1. - .11 * flight);

      // One continuous sweep through the assembled mark. At the right edge it
      // narrows to the bevel and runs down to the tip, then releases.
      vec2 pixel = uv * vec2(516.,465.);
      float join = min(length(pixel - vec2(236.,177.)),
        min(length(pixel - vec2(216.,310.)), length(pixel - vec2(428.,273.))));
      float seated = 1. - smoothstep(.0,.24,flight);
      metal *= 1. - .55 * seated * strip(join,31.);
      float catchLight = strip(polish - .078, .065) * smoothstep(-.07, .008, polish);
      float pass = smoothstep(0., .9, polish);
      float band = uv.x - .29 * (1. - uv.y) - mix(-.43, 1.09, pass);
      float fade = smoothstep(0., .17, polish) * (1. - smoothstep(.69,.92,polish));
      float sweep = band + .034 * key;
      float highlight = (strip(sweep, .118) * .13 + strip(sweep, .031) * .12) * fade;
      highlight += (.16 + rim * .74) * strip(join, 39.) * catchLight;
      highlight += rim * .59 * strip(band, .098) * fade;
      float tip = strip(uv.x - 1., .011) * smoothstep(.55, .69, uv.y);
      highlight += tip * .63 * strip(uv.y - mix(.56,1.1,smoothstep(.67,1.,polish)), .162)
        * smoothstep(.61,.78,polish) * (1. - smoothstep(.88,1.,polish));
      highlight += proximity * (.23 * strip(delta.y + .4 * delta.x + .1 * key, .116) + rim * .45);
      metal += highlight * silver;
      // Shoulder roll-off leaves room for silver highlights without a white flash.
      color = vec4(metal / (1. + .49 * metal), 1.);
    }
  `;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }

  function initialise() {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    for (const blade of blades) blade.mesh = makeBlade(profiles[blade.name]);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    // Filter minute milling marks with mipmaps instead of sampling a repeating
    // stripe pattern at grazing angles, where unfiltered lines would shimmer.
    const noise = new Uint8Array(256 * 256);
    let seed = 2179;
    for (let i = 0; i < noise.length; i++) {
      seed = Math.imul(1664525, seed) + 1013904223;
      noise[i] = seed >>> 24;
    }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, noise);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const name of ["rotation", "pivot", "travel", "flight", "polish", "light"]) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return true;
  }

  function orientation(angles, amount) {
    const [x, y, z] = angles.map(a => a * amount * PI / 180);
    const cx = cos(x), cy = cos(y), cz = cos(z);
    const sx = sin(x), sy = sin(y), sz = sin(z);
    return [
      cy * cz - sx * sy * sz, cy * sz + sx * sy * cz, -sy * cx,
      -cx * sz, cx * cz, sx,
      sy * cz + sx * cy * sz, sy * sz - sx * cy * cz, cx * cy,
    ];
  }

  function smooth(t) {
    t = Math.min(1, Math.max(0, t));
    return t * t * (3 - 2 * t);
  }

  const uniforms = {};
  let ready = false;
  let clock, contact, duration;
  let request = 0;
  let lastTime = 0;
  let inView = true;
  let resizePending = true;
  let quality = 1;
  let samples = 0;
  let elapsed = 0;
  let intensity = 0;
  let pointer = null;
  let spot = [.5, .5];

  function draw(now) {
    request = 0;
    if (!motion.matches || document.hidden || !inView || !clock || gl.isContextLost()) return;
    const time = clock.currentTime ?? 0;
    const polish = clock.playState === "finished" ? 1 : Math.min(1, (time - contact) / duration);
    const dt = lastTime ? Math.min(now - lastTime, 64) : 16;
    // Check the initial turn once, away from shader warmup and the contact.
    // Leave the canvas at one resolution throughout the final silver sweep.
    if (samples < 9 && lastTime && time > 210 && time < 800 && clock.playState === "running") {
      elapsed += dt;
      samples++;
      if (samples === 9 && elapsed / samples > 22) {
        quality = Math.max(.64, Math.sqrt(15 * samples / elapsed));
        resizePending = true;
      }
    }
    lastTime = now;
    const target = pointer && polish >= 1 ? 1 : 0;
    intensity += (target - intensity) * (1 - Math.exp(-dt / 118));
    if (Math.abs(intensity - target) < .005) intensity = target;
    if (pointer) spot = pointer;
    if (resizePending) fitCanvas();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(uniforms.polish, polish);
    gl.uniform3f(uniforms.light, spot[0], spot[1], intensity);
    for (const blade of blades) {
      const p = (time - blade.start) / (contact - blade.start);
      // The broad arc ends with a short, straight seating movement.
      const move = .875 * (1 - smooth(p / .965)) + .125 * (1 - smooth((p - .82) / .18));
      const rotation = 1 - smooth(p / .93);
      const [x, y, z] = blade.offset;
      const lift = (blade.name === "top" ? -14 : 23) * move * (1 - move) * 4;
      gl.uniform2fv(uniforms.pivot, blade.pivot);
      gl.uniform3f(uniforms.travel, x * move, y * move + lift, z * move);
      gl.uniformMatrix3fv(uniforms.rotation, false, orientation(blade.angle, rotation));
      gl.uniform1f(uniforms.flight, move);
      gl.bindVertexArray(blade.mesh.vao);
      gl.drawElements(gl.TRIANGLES, blade.mesh.count, gl.UNSIGNED_SHORT, 0);
    }
    if (!mark.classList.contains("has-depth")) mark.classList.add("has-depth");
    if (polish < 1 || intensity !== target) schedule();
  }

  function schedule() {
    if (clock && !request && motion.matches && !document.hidden && inView) request = requestAnimationFrame(draw);
  }

  // Resizing clears the backing store. Do it only when drawing its next frame.
  function fitCanvas() {
    resizePending = false;
    const scale = Math.min(2, Math.max(1.25, window.devicePixelRatio));
    const logicalWidth = frame.clientWidth * 1.4;
    const width = Math.round(Math.max(Math.min(logicalWidth, 1480),
      Math.min(1480, logicalWidth * scale) * quality));
    if (!width || canvas.width === width) return;
    canvas.width = width;
    canvas.height = Math.round(width * 465 / 516);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function syncTimeline() {
    if (!motion.matches) return;
    const animations = mark.getAnimations({subtree: true});
    const sweep = animations.find(a => a.animationName === "polish-assembled-bevel");
    const flights = blades.map(blade => animations.find(a => a.animationName === "assemble-logo" &&
      a.effect?.target?.classList?.contains("metal-piece-" + blade.name)));
    if (!sweep || flights.includes(undefined) || gl.isContextLost()) {
      fallback();
      return;
    }
    if (clock === sweep) return;
    // If the script arrived late, keep this run entirely in CSS and use 3D on replay.
    if (!ready) {
      if (sweep.currentTime > 125 || !initialise()) return;
      ready = true;
    }
    clock = sweep;
    const timing = sweep.effect.getTiming();
    contact = timing.delay;
    duration = timing.duration;
    blades.forEach((blade, i) => { blade.start = flights[i].effect.getTiming().delay; });
    lastTime = 0;
    intensity = 0;
    pointer = null;
    resizePending = true;
    schedule();
  }

  function suspend() {
    cancelAnimationFrame(request);
    request = lastTime = 0;
  }

  function fallback() {
    suspend();
    clock = null;
    mark.classList.remove("has-depth");
  }

  frame.addEventListener("metal-light", event => {
    pointer = event.detail;
    schedule();
  });
  canvas.addEventListener("webglcontextlost", fallback);
  motion.addEventListener("change", () => {
    fallback();
    if (motion.matches) syncTimeline();
  });
  mark.addEventListener("animationstart", event => {
    if (event.animationName === "stage-camera") syncTimeline();
  });
  document.addEventListener("visibilitychange", () => document.hidden ? suspend() : schedule());
  new ResizeObserver(() => {
    resizePending = true;
    schedule();
  }).observe(frame);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) schedule();
    else suspend();
  }).observe(frame);
  mark.prepend(canvas);
  syncTimeline();
})();
