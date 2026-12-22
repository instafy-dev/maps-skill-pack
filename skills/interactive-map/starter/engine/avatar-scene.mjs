// One transparent depth buffer for the whole party. Geometry stays on the GPU,
// only the bone poses, sizes and materials change. Coordinates are in metres.
const vert = `#version 300 es
precision highp float;
layout(location=0) in vec3 sphere;
layout(location=1) in vec3 origin;
layout(location=2) in vec3 X;
layout(location=3) in vec3 Y;
layout(location=4) in vec3 Z;
layout(location=5) in vec3 dye;
layout(location=6) in vec2 finish;
uniform mat3 camera;
uniform vec2 viewport;
uniform vec3 anchor;
out vec3 normal;
flat out vec3 albedo;
flat out float gloss;
void main(){
  // Rounded boxes, ellipsoids and tubes share a parameterization. The
  // surface normal uses inverse scale so narrow edges catch the light.
  vec3 v = max(abs(sphere), vec3(.000001));
  vec3 pt = sign(sphere)*pow(v,vec3(finish.x));
  vec3 n = sign(sphere)*pow(v,vec3(2.-finish.x));
  mat3 basis = mat3(X,Y,Z);
  vec3 p = camera*(origin + basis*pt);
  normal = normalize(camera*basis*(n/vec3(dot(X,X), dot(Y,Y), dot(Z,Z))));
  if(finish.y<0.)normal=pt;
  float w = 1.+p.z*.062;
  vec2 clip = anchor.xy * vec2(2.,-2.) / viewport + vec2(-1.,1.);
  gl_Position = vec4(clip*w + p.xy*anchor.z*2./viewport, p.z*.18, w);
  gloss=finish.y;
  albedo=dye;
}`;
const frag = `#version 300 es
precision highp float;
in vec3 normal;
flat in vec3 albedo;
flat in float gloss;
uniform float opacity;
out vec4 outColor;
void main(){
  vec3 n=normalize(normal);
  if(gloss<0.){
    outColor=vec4(albedo, -gloss*pow(max(0.,n.z),1.6)*opacity);
    return;
  }
  vec3 light=normalize(vec3(-.6,.8,-.52));
  float diffuse=max(0.,dot(n,light));
  float sky=max(0.,n.y);
  float edge=pow(1.-clamp(-n.z,0.,1.),3.);
  vec3 halfVector=normalize(light+vec3(0.,0.,-1.));
  float spec=pow(max(0.,dot(n,halfVector)),mix(18.,65.,gloss));
  vec3 c=albedo*(vec3(.54,.56,.63)+diffuse*vec3(.55,.53,.49)+sky*.10);
  c+=vec3(.87,.94,1.)*(spec*(.055+.8*gloss)+edge*(.09+.13*gloss));
  if(gloss>.95){
    // Snow, tree line and sky reflected by the curved goggle lens.
    float h=n.y+.10*sin(n.x*8.);
    c=mix(c,vec3(.98,.88,.72),.22*smoothstep(.03,.25,-h));
    c*=.64+.36*smoothstep(-.075,.02,abs(h-.015));
    c+=vec3(.32,.44,.49)*smoothstep(.0,.48,h);
  }
  outColor=vec4(c,opacity);
}`;

function makeProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program, sh);
    gl.deleteShader(sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return program;
}

function buffers(gl, capacity) {
  const verts = [],
    faces = [],
    slices = 20,
    rings = 12;
  for (let i = 0; i <= rings; i++) {
    const a = Math.PI * (i / rings - .5);
    for (let j = 0; j < slices; j++) {
      const b = j * 2 * Math.PI / slices;
      verts.push(Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a));
      const k = i * slices + j,
        l = i * slices + (j + 1) % slices;
      if (i < rings) faces.push(k, l, l + slices, k, l + slices, k + slices);
    }
  }
  // Stabilize the signed powers at the seams.
  const array = gl.ARRAY_BUFFER;
  gl.bindBuffer(array, gl.createBuffer());
  gl.bufferData(array, new Float32Array(verts.map(v => Math.abs(v) < 1e-6 ? 0 : v)), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(faces), gl.STATIC_DRAW);
  gl.bindBuffer(array, gl.createBuffer());
  gl.bufferData(array, capacity, gl.DYNAMIC_DRAW);
  for (let i = 1; i <= 6; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, i === 6 ? 2 : 3, gl.FLOAT, false, 17 * 4, (i - 1) * 12);
    gl.vertexAttribDivisor(i, 1);
  }
  return faces.length;
}
const colors = new Map();

function rgb(hex) {
  if (!colors.has(hex)) colors.set(hex, hex.slice(1).match(/../g).map(s => parseInt(s, 16) / 255));
  return colors.get(hex);
}

export function createScene(root, invalidate) {
  const canvas = document.createElement('canvas');
  canvas.className = 'uw-group-scene';
  canvas.setAttribute('aria-hidden', 'true');
  root.appendChild(canvas);
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    depth: true,
    premultipliedAlpha: true
  });
  if (!gl) {
    canvas.remove();
    return null;
  }
  const batch = new Float32Array(160 * 17);
  let length = 0,
    indices,
    vp,
    view,
    anchor,
    opacity,
    ready = false;
  function init() {
    if (!canvas.isConnected) return;
    const program = makeProgram(gl);
    gl.useProgram(program);
    const loc = name => gl.getUniformLocation(program, name);
    vp = loc('viewport');
    view = loc('camera');
    anchor = loc('anchor');
    opacity = loc('opacity');
    indices = buffers(gl, batch.byteLength);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    ready = true;
    invalidate();
  }
  try {
    init();
  } catch {
    canvas.remove();
    return null;
  }
  canvas.addEventListener('webglcontextlost', event => {
    if (!canvas.isConnected) return;
    event.preventDefault();
    ready = false;
    invalidate();
  });
  canvas.addEventListener('webglcontextrestored', init);
  function part(at, x, y, z, color, round = 1, gloss = .04) {
    const i = length;
    batch.set(at, i);
    batch.set(x, i + 3);
    batch.set(y, i + 6);
    batch.set(z, i + 9);
    batch.set(rgb(color), i + 12);
    batch[i + 15] = round;
    batch[i + 16] = gloss;
    length += 17;
  }
  function draw(alpha = 1) {
    if (!length) return;
    gl.uniform1f(opacity, alpha);
    // Keep only the nearest surface of a faded figure. Blending its limbs
    // over one another would make overlapping parts appear opaque.
    if (alpha < 1) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ZERO, gl.ONE, gl.ZERO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch, 0, length);
    gl.drawElementsInstanced(gl.TRIANGLES, indices, gl.UNSIGNED_SHORT, 0, length / 17);
    if (alpha < 1) gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    length = 0;
  }
  function begin(w, h) {
    if (!ready || !w || !h) return false;
    const dpr = Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(4e6 / (w * h)));
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(vp, w, h);
    return true;
  }
  function pose(x, y, scale, yaw, pitch) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      a = Math.sin(pitch),
      b = Math.cos(pitch);
    gl.uniformMatrix3fv(view, false, [c, -s * b, -s * a, s, c * b, c * a, 0, a, -b]);
    gl.uniform3f(anchor, x, y, scale);
  }
  // Before begin() clears the scene for the map, use one empty corner for
  // a fixed pose. Copy just that tile, once per member or activity change.
  function portrait(model, color, activity) {
    const size = 96;
    if (!ready || canvas.width < size || canvas.height < size) return;
    const image = document.createElement('canvas');
    image.width = image.height = size;
    const ctx = image.getContext('2d');
    if (!ctx) return null;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, canvas.height - size, size, size);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(vp, canvas.width, canvas.height);
    try {
      const car = activity === 'drive';
      pose(43, car ? 64 : 83, car ? 42 : 41, 1.05, car ? .98 : 1.15);
      model(part, color, activity, .38, 0);
      draw();
    } finally {
      gl.disable(gl.SCISSOR_TEST);
    }
    // Snapshot the tile before the next clear. A deferred canvas-to-canvas
    // draw on WebKit can otherwise leave a transparent portrait in the list.
    try {
      const pixels = new Uint8Array(size * size * 4);
      gl.readPixels(0, canvas.height - size, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const tile = ctx.createImageData(size, size);
      let opaque = 0;
      // WebGL rows start at the bottom and our blend stores premultiplied RGB.
      for (let y = 0; y < size; y++) {
        let src = y * size * 4, dst = (size - 1 - y) * size * 4;
        for (let x = 0; x < size; x++, src += 4, dst += 4) {
          const a = pixels[src + 3];
          if (!a) continue;
          if (a >= 128) opaque++;
          for (let c = 0; c < 3; c++) tile.data[dst + c] = pixels[src + c] * 255 / a;
          tile.data[dst + 3] = a;
        }
      }
      if (opaque < 64) return null;
      ctx.putImageData(tile, 0, 0);
      return ctx.isContextLost?.() ? null : image;
    } catch { return null; }
  }
  function destroy() {
    ready = false;
    canvas.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return {
    canvas,
    begin,
    portrait,
    pose,
    part,
    draw,
    destroy
  };
}
