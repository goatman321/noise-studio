// WebGL-accelerated procedural noise & terrain engine (with CPU Canvas2D fallback + optional 3D terrain mesh)
window.NoiseEngine = (() => {
  // Deterministic Mulberry32 PRNG for reproducible seed tables & octave offsets
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildPermutation(seed) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    const rng = mulberry32(seed);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    const perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    return { p, perm };
  }

  function buildOctaveOffsets(seed, maxOctaves = 8) {
    const rng = mulberry32((seed ^ 0x517cc1b7) >>> 0);
    const offsets = new Float32Array(maxOctaves * 2);
    for (let i = 0; i < maxOctaves; i++) {
      // Keep coordinates in a float32-friendly range so WebGL precision stays razor-sharp
      offsets[i * 2] = (rng() - 0.5) * 200.0;
      offsets[i * 2 + 1] = (rng() - 0.5) * 200.0;
    }
    return offsets;
  }

  function algoToInt(algo) {
    switch (algo) {
      case "Simplex": return 1;
      case "Worley": return 2;
      case "Value": return 3;
      default: return 0; // Perlin
    }
  }

  // ==================== SHARED GLSL BIOME COLOR FUNCTION ====================
  const GLSL_BIOME_COLOR = `
    vec3 evalBiomeColor(float h, float water, float sand, float grass, float rock, float snow, float smoothMode) {
      bool sm = smoothMode > 0.5;
      if (h <= water) {
        float t = water > 1e-5 ? clamp(h / water, 0.0, 1.0) : 1.0;
        if (sm) return mix(vec3(16.0, 46.0, 82.0), vec3(46.0, 134.0, 193.0), t) / 255.0;
        return mix(vec3(22.0, 74.0, 128.0), vec3(38.0, 118.0, 178.0), t * 0.5 + 0.25) / 255.0;
      }
      if (h <= sand) {
        float t = (sand - water) > 1e-5 ? clamp((h - water) / (sand - water), 0.0, 1.0) : 1.0;
        if (sm) return mix(vec3(230.0, 211.0, 154.0), vec3(214.0, 186.0, 116.0), t) / 255.0;
        return mix(vec3(224.0, 200.0, 136.0), vec3(218.0, 192.0, 124.0), t) / 255.0;
      }
      if (h <= grass) {
        float t = (grass - sand) > 1e-5 ? clamp((h - sand) / (grass - sand), 0.0, 1.0) : 1.0;
        if (sm) return mix(vec3(86.0, 152.0, 66.0), vec3(45.0, 102.0, 47.0), t) / 255.0;
        return mix(vec3(72.0, 136.0, 58.0), vec3(56.0, 114.0, 50.0), t) / 255.0;
      }
      if (h <= rock) {
        float t = (rock - grass) > 1e-5 ? clamp((h - grass) / (rock - grass), 0.0, 1.0) : 1.0;
        if (sm) return mix(vec3(130.0, 122.0, 112.0), vec3(84.0, 80.0, 76.0), t) / 255.0;
        return mix(vec3(116.0, 110.0, 104.0), vec3(96.0, 92.0, 88.0), t) / 255.0;
      }
      if (h <= snow) {
        float t = (snow - rock) > 1e-5 ? clamp((h - rock) / (snow - rock), 0.0, 1.0) : 1.0;
        if (sm) return mix(vec3(152.0, 160.0, 168.0), vec3(232.0, 238.0, 244.0), t) / 255.0;
        return mix(vec3(205.0, 214.0, 222.0), vec3(228.0, 236.0, 242.0), t) / 255.0;
      }
      float peakT = (1.0 - snow) > 1e-5 ? clamp((h - snow) / (1.0 - snow), 0.0, 1.0) : 1.0;
      return mix(vec3(236.0, 242.0, 248.0), vec3(255.0, 255.0, 255.0), peakT) / 255.0;
    }
  `;

  // ==================== WEBGL 2D NOISE & COLOR SHADERS ====================
  const VS_QUAD = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FS_NOISE_RAW = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uPermTex;
    uniform int uAlgorithm;
    uniform float uScale;
    uniform int uOctaves;
    uniform float uPersistence;
    uniform float uLacunarity;
    uniform vec2 uOffsets[8];

    float perm(float x) {
      float idx = mod(floor(x), 256.0);
      if (idx < 0.0) idx += 256.0;
      return floor(texture2D(uPermTex, vec2((idx + 0.5) / 256.0, 0.5)).r * 255.0 + 0.5);
    }

    vec2 gradFromHash(float h) {
      float ang = mod(h, 12.0) * 0.5235987756; // 2*PI / 12
      return vec2(cos(ang), sin(ang));
    }

    float fade(float t) {
      return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    }

    float perlin2D(vec2 p) {
      vec2 pi = floor(p);
      vec2 pf = p - pi;
      float u = fade(pf.x);
      float v = fade(pf.y);

      float pX0 = perm(pi.x);
      float pX1 = perm(pi.x + 1.0);
      float aa = perm(pX0 + pi.y);
      float ab = perm(pX0 + pi.y + 1.0);
      float ba = perm(pX1 + pi.y);
      float bb = perm(pX1 + pi.y + 1.0);

      float x1 = mix(dot(gradFromHash(aa), pf), dot(gradFromHash(ba), pf - vec2(1.0, 0.0)), u);
      float x2 = mix(dot(gradFromHash(ab), pf - vec2(0.0, 1.0)), dot(gradFromHash(bb), pf - vec2(1.0, 1.0)), u);
      return mix(x1, x2, v);
    }

    float simplex2D(vec2 p) {
      const float F2 = 0.3660254037844386;
      const float G2 = 0.21132486540518713;

      float s = (p.x + p.y) * F2;
      vec2 ij = floor(p + s);
      float t = (ij.x + ij.y) * G2;
      vec2 p0 = p - (ij - t);

      vec2 ij1 = (p0.x > p0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
      vec2 p1 = p0 - ij1 + G2;
      vec2 p2 = p0 - 1.0 + 2.0 * G2;

      float gi0 = perm(ij.x + perm(ij.y));
      float gi1 = perm(ij.x + ij1.x + perm(ij.y + ij1.y));
      float gi2 = perm(ij.x + 1.0 + perm(ij.y + 1.0));

      float n0 = 0.0;
      float t0 = 0.5 - dot(p0, p0);
      if (t0 > 0.0) {
        t0 *= t0;
        n0 = t0 * t0 * dot(gradFromHash(gi0), p0);
      }

      float n1 = 0.0;
      float t1 = 0.5 - dot(p1, p1);
      if (t1 > 0.0) {
        t1 *= t1;
        n1 = t1 * t1 * dot(gradFromHash(gi1), p1);
      }

      float n2 = 0.0;
      float t2 = 0.5 - dot(p2, p2);
      if (t2 > 0.0) {
        t2 *= t2;
        n2 = t2 * t2 * dot(gradFromHash(gi2), p2);
      }

      return 70.0 * (n0 + n1 + n2);
    }

    float worley2D(vec2 p, float octShift) {
      vec2 cell = floor(p);
      float minDistSq = 10.0;
      for (int dy = -1; dy <= 1; dy++) {
        for (int dx = -1; dx <= 1; dx++) {
          vec2 c = cell + vec2(float(dx), float(dy));
          float hx = perm(c.x + perm(c.y + octShift));
          float hy = perm(c.y + 37.0 + perm(c.x + 17.0 + octShift));
          vec2 feature = c + vec2(hx, hy) / 255.0;
          vec2 d = feature - p;
          minDistSq = min(minDistSq, dot(d, d));
        }
      }
      return clamp(sqrt(minDistSq), 0.0, 1.41421356) / 1.41421356;
    }

    float value2D(vec2 p) {
      vec2 pi = floor(p);
      vec2 pf = p - pi;
      float u = fade(pf.x);
      float v = fade(pf.y);

      float pX0 = perm(pi.x);
      float pX1 = perm(pi.x + 1.0);
      float v00 = perm(pX0 + pi.y) / 255.0;
      float v10 = perm(pX1 + pi.y) / 255.0;
      float v01 = perm(pX0 + pi.y + 1.0) / 255.0;
      float v11 = perm(pX1 + pi.y + 1.0) / 255.0;

      return mix(mix(v00, v10, u), mix(v01, v11, u), v);
    }

    void main() {
      // Flip Y so UV (0,0) matches top-left like WPF Bitmap
      vec2 coord = vec2(vUv.x, 1.0 - vUv.y);
      float amplitude = 1.0;
      float frequency = uScale;
      float sum = 0.0;
      float maxAmp = 0.0;

      for (int o = 0; o < 8; o++) {
        if (o >= uOctaves) break;
        vec2 sp = coord * frequency + uOffsets[o];
        float sampleVal = 0.0;
        if (uAlgorithm == 0) sampleVal = perlin2D(sp);
        else if (uAlgorithm == 1) sampleVal = simplex2D(sp);
        else if (uAlgorithm == 2) sampleVal = worley2D(sp, float(o) * 31.0);
        else sampleVal = value2D(sp);

        sum += sampleVal * amplitude;
        maxAmp += amplitude;
        amplitude *= uPersistence;
        frequency *= uLacunarity;
      }

      float raw = sum / max(maxAmp, 1e-5);
      // Pack raw [-2, 2] into 16-bit RG channels (65536 levels, zero float-FBO extensions required)
      float enc = clamp((raw + 2.0) * 0.25, 0.0, 1.0);
      float v16 = floor(enc * 65535.0 + 0.5);
      float hi = floor(v16 / 256.0) / 255.0;
      float lo = mod(v16, 256.0) / 255.0;
      gl_FragColor = vec4(hi, lo, 0.0, 1.0);
    }
  `;

  const FS_COLORIZE = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uRawTex;
    uniform float uMinEnc;
    uniform float uMaxEnc;
    uniform float uWater;
    uniform float uSand;
    uniform float uGrass;
    uniform float uRock;
    uniform float uSnow;
    uniform float uSmooth;
    uniform float uColored;

    ${GLSL_BIOME_COLOR}

    void main() {
      vec4 rawPx = texture2D(uRawTex, vUv);
      float v16 = floor(rawPx.r * 255.0 + 0.5) * 256.0 + floor(rawPx.g * 255.0 + 0.5);
      float enc = v16 / 65535.0;
      float range = uMaxEnc - uMinEnc;
      float h = range > 1e-6 ? clamp((enc - uMinEnc) / range, 0.0, 1.0) : 0.5;

      if (uColored < 0.5) {
        gl_FragColor = vec4(vec3(h), 1.0);
        return;
      }

      vec3 col = evalBiomeColor(h, uWater, uSand, uGrass, uRock, uSnow, uSmooth);
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  // ==================== WEBGL 3D TERRAIN SHADERS ====================
  const VS_TERRAIN_3D = `
    attribute vec2 aGridUv;
    uniform sampler2D uHeightTex;
    uniform mat4 uMvp;
    uniform float uHeightScale;
    uniform float uWaterLevel;
    uniform float uTexelStep;

    varying float vHeight;
    varying vec3 vNormal;

    float sampleH(vec2 uv) {
      vec4 c = texture2D(uHeightTex, clamp(uv, 0.0, 1.0));
      float v16 = floor(c.r * 255.0 + 0.5) * 256.0 + floor(c.g * 255.0 + 0.5);
      return v16 / 65535.0;
    }

    void main() {
      float h = sampleH(aGridUv);
      float dispH = max(h, uWaterLevel);
      float hL = max(sampleH(aGridUv - vec2(uTexelStep, 0.0)), uWaterLevel);
      float hR = max(sampleH(aGridUv + vec2(uTexelStep, 0.0)), uWaterLevel);
      float hD = max(sampleH(aGridUv - vec2(0.0, uTexelStep)), uWaterLevel);
      float hU = max(sampleH(aGridUv + vec2(0.0, uTexelStep)), uWaterLevel);

      float dx = (hR - hL) * uHeightScale;
      float dz = (hU - hD) * uHeightScale;
      float span = 2.0 * uTexelStep * 2.0; // mesh spans [-1, 1] => length 2
      vNormal = normalize(vec3(-dx, span, -dz));
      vHeight = h;

      vec3 worldPos = vec3(
        (aGridUv.x - 0.5) * 2.0,
        (dispH - 0.35) * uHeightScale,
        (aGridUv.y - 0.5) * 2.0
      );
      gl_Position = uMvp * vec4(worldPos, 1.0);
    }
  `;

  const FS_TERRAIN_3D = `
    precision highp float;
    varying float vHeight;
    varying vec3 vNormal;

    uniform float uWater;
    uniform float uSand;
    uniform float uGrass;
    uniform float uRock;
    uniform float uSnow;
    uniform float uSmooth;
    uniform float uColored;

    ${GLSL_BIOME_COLOR}

    void main() {
      vec3 baseCol = uColored > 0.5
        ? evalBiomeColor(vHeight, uWater, uSand, uGrass, uRock, uSnow, uSmooth)
        : vec3(vHeight);

      vec3 N = normalize(vNormal);
      vec3 L = normalize(vec3(0.55, 0.85, 0.45));
      float diff = max(dot(N, L), 0.0);
      float hemi = 0.5 + 0.5 * N.y;

      vec3 lit = baseCol * (0.32 + 0.22 * hemi + 0.68 * diff);

      // Subtle glossy highlight on water surface
      if (uColored > 0.5 && vHeight <= uWater) {
        vec3 V = normalize(vec3(0.0, 0.7, 0.7));
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 32.0) * 0.28;
        lit += vec3(spec);
      }

      gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error("Shader compile error: " + info);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error("Program link error: " + info);
    }
    return prog;
  }

  // ==================== CPU FALLBACK ENGINE ====================
  const GRAD2 = [
    [1, 1], [-1, 1], [1, -1], [-1, -1],
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [0.70710678, 0.70710678], [-0.70710678, 0.70710678],
    [0.70710678, -0.70710678], [-0.70710678, -0.70710678]
  ];
  const F2 = 0.3660254037844386;
  const G2 = 0.21132486540518713;

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + t * (b - a); }

  function perlin2D_CPU(x, y, perm) {
    const fx = Math.floor(x), fy = Math.floor(y);
    const xi = fx & 255, yi = fy & 255;
    const xf = x - fx, yf = y - fy;
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[xi] + yi] % 12;
    const ab = perm[perm[xi] + yi + 1] % 12;
    const ba = perm[perm[xi + 1] + yi] % 12;
    const bb = perm[perm[xi + 1] + yi + 1] % 12;
    const dAA = GRAD2[aa][0] * xf + GRAD2[aa][1] * yf;
    const dBA = GRAD2[ba][0] * (xf - 1) + GRAD2[ba][1] * yf;
    const dAB = GRAD2[ab][0] * xf + GRAD2[ab][1] * (yf - 1);
    const dBB = GRAD2[bb][0] * (xf - 1) + GRAD2[bb][1] * (yf - 1);
    return lerp(lerp(dAA, dBA, u), lerp(dAB, dBB, u), v);
  }

  function simplex2D_CPU(xin, yin, perm) {
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    const gi0 = perm[ii + perm[jj]] % 12;
    const gi1 = perm[ii + i1 + perm[jj + j1]] % 12;
    const gi2 = perm[ii + 1 + perm[jj + 1]] % 12;

    let n0 = 0, n1 = 0, n2 = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { t0 *= t0; n0 = t0 * t0 * (GRAD2[gi0][0] * x0 + GRAD2[gi0][1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { t1 *= t1; n1 = t1 * t1 * (GRAD2[gi1][0] * x1 + GRAD2[gi1][1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { t2 *= t2; n2 = t2 * t2 * (GRAD2[gi2][0] * x2 + GRAD2[gi2][1] * y2); }
    return 70 * (n0 + n1 + n2);
  }

  function worley2D_CPU(x, y, perm, octShift) {
    const cx0 = Math.floor(x), cy0 = Math.floor(y);
    let minD = 10;
    for (let dy = -1; dy <= 1; dy++) {
      const cy = cy0 + dy;
      for (let dx = -1; dx <= 1; dx++) {
        const cx = cx0 + dx;
        const hx = perm[(cx & 255) + perm[(cy + octShift) & 255]] / 255;
        const hy = perm[((cy + 37) & 255) + perm[(cx + 17 + octShift) & 255]] / 255;
        const ddx = cx + hx - x;
        const ddy = cy + hy - y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < minD) minD = d2;
      }
    }
    return Math.min(Math.sqrt(minD), 1.41421356) / 1.41421356;
  }

  function value2D_CPU(x, y, perm) {
    const fx = Math.floor(x), fy = Math.floor(y);
    const xi = fx & 255, yi = fy & 255;
    const u = fade(x - fx), v = fade(y - fy);
    const v00 = perm[perm[xi] + yi] / 255;
    const v10 = perm[perm[xi + 1] + yi] / 255;
    const v01 = perm[perm[xi] + yi + 1] / 255;
    const v11 = perm[perm[xi + 1] + yi + 1] / 255;
    return lerp(lerp(v00, v10, u), lerp(v01, v11, u), v);
  }

  function evalBiomeColorCPU(h, water, sand, grass, rock, snow, smooth, out, idx) {
    let r1, g1, b1, r2, g2, b2, t;
    if (h <= water) {
      t = water > 1e-5 ? Math.max(0, Math.min(1, h / water)) : 1;
      if (smooth) { r1 = 16; g1 = 46; b1 = 82; r2 = 46; g2 = 134; b2 = 193; }
      else { r1 = 22; g1 = 74; b1 = 128; r2 = 38; g2 = 118; b2 = 178; t = t * 0.5 + 0.25; }
    } else if (h <= sand) {
      t = (sand - water) > 1e-5 ? Math.max(0, Math.min(1, (h - water) / (sand - water))) : 1;
      if (smooth) { r1 = 230; g1 = 211; b1 = 154; r2 = 214; g2 = 186; b2 = 116; }
      else { r1 = 224; g1 = 200; b1 = 136; r2 = 218; g2 = 192; b2 = 124; }
    } else if (h <= grass) {
      t = (grass - sand) > 1e-5 ? Math.max(0, Math.min(1, (h - sand) / (grass - sand))) : 1;
      if (smooth) { r1 = 86; g1 = 152; b1 = 66; r2 = 45; g2 = 102; b2 = 47; }
      else { r1 = 72; g1 = 136; b1 = 58; r2 = 56; g2 = 114; b2 = 50; }
    } else if (h <= rock) {
      t = (rock - grass) > 1e-5 ? Math.max(0, Math.min(1, (h - grass) / (rock - grass))) : 1;
      if (smooth) { r1 = 130; g1 = 122; b1 = 112; r2 = 84; g2 = 80; b2 = 76; }
      else { r1 = 116; g1 = 110; b1 = 104; r2 = 96; g2 = 92; b2 = 88; }
    } else if (h <= snow) {
      t = (snow - rock) > 1e-5 ? Math.max(0, Math.min(1, (h - rock) / (snow - rock))) : 1;
      if (smooth) { r1 = 152; g1 = 160; b1 = 168; r2 = 232; g2 = 238; b2 = 244; }
      else { r1 = 205; g1 = 214; b1 = 222; r2 = 228; g2 = 236; b2 = 242; }
    } else {
      t = (1 - snow) > 1e-5 ? Math.max(0, Math.min(1, (h - snow) / (1 - snow))) : 1;
      r1 = 236; g1 = 242; b1 = 248; r2 = 255; g2 = 255; b2 = 255;
    }
    out[idx] = (r1 + (r2 - r1) * t) | 0;
    out[idx + 1] = (g1 + (g2 - g1) * t) | 0;
    out[idx + 2] = (b1 + (b2 - b1) * t) | 0;
    out[idx + 3] = 255;
  }

  // ==================== MATRIX MATH FOR 3D CAMERA ====================
  function mat4Perspective(fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, (2 * far * near) * nf, 0
    ]);
  }

  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let zLen = Math.hypot(zx, zy, zz) || 1;
    zx /= zLen; zy /= zLen; zz /= zLen;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    let xLen = Math.hypot(xx, xy, xz) || 1;
    xx /= xLen; xy /= xLen; xz /= xLen;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1
    ]);
  }

  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        out[col * 4 + row] =
          a[row] * b[col * 4] +
          a[4 + row] * b[col * 4 + 1] +
          a[8 + row] * b[col * 4 + 2] +
          a[12 + row] * b[col * 4 + 3];
      }
    }
    return out;
  }

  // ==================== MAIN ENGINE INSTANCE ====================
  function createEngine(canvas2d, canvas3d) {
    let gl = null;
    let gl3d = null;
    let backend = "CPU";

    // Cached heightmap & stats
    let cachedHeightmap = null;
    let cachedSize = 0;
    let cachedMinEnc = 0;
    let cachedMaxEnc = 1;
    let lastCalcMs = 0;

    // WebGL 2D resources
    let progNoise = null;
    let progColor = null;
    let quadBuf = null;
    let permTex = null;
    let rawTex = null;
    let rawFbo = null;
    let fboSize = 0;
    let readBuf = null;

    // WebGL 3D resources
    let prog3d = null;
    let meshVbo = null;
    let meshIbo = null;
    let meshIndexCount = 0;
    let heightTex3d = null;
    let heightTex3dSize = 0;
    let heightPackBuf = null;
    const GRID_N = 150;

    function initWebGL2D() {
      const opts = { preserveDrawingBuffer: true, antialias: false, alpha: false };
      gl = canvas2d.getContext("webgl", opts) || canvas2d.getContext("experimental-webgl", opts);
      if (!gl) return false;

      try {
        progNoise = createProgram(gl, VS_QUAD, FS_NOISE_RAW);
        progColor = createProgram(gl, VS_QUAD, FS_COLORIZE);

        quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

        permTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, permTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        rawTex = gl.createTexture();
        rawFbo = gl.createFramebuffer();
        backend = "WebGL";
        return true;
      } catch (err) {
        console.warn("WebGL 2D init failed, falling back to CPU:", err);
        gl = null;
        // Replace canvas2d so subsequent getContext("2d") is not blocked by the bound WebGL context
        if (canvas2d.parentNode) {
          const fresh = canvas2d.cloneNode(false);
          canvas2d.parentNode.replaceChild(fresh, canvas2d);
          canvas2d = fresh;
        }
        return false;
      }
    }

    function initWebGL3D() {
      if (!canvas3d) return false;
      const opts = { antialias: true, alpha: true };
      gl3d = canvas3d.getContext("webgl", opts) || canvas3d.getContext("experimental-webgl", opts);
      if (!gl3d) return false;

      // Require vertex texture fetch for displacement
      if (gl3d.getParameter(gl3d.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 1) {
        gl3d = null;
        return false;
      }

      try {
        prog3d = createProgram(gl3d, VS_TERRAIN_3D, FS_TERRAIN_3D);

        const verts = new Float32Array((GRID_N + 1) * (GRID_N + 1) * 2);
        let vi = 0;
        for (let z = 0; z <= GRID_N; z++) {
          const v = z / GRID_N;
          for (let x = 0; x <= GRID_N; x++) {
            verts[vi++] = x / GRID_N;
            verts[vi++] = v;
          }
        }

        const indices = new Uint16Array(GRID_N * GRID_N * 6);
        let ii = 0;
        const rowStride = GRID_N + 1;
        for (let z = 0; z < GRID_N; z++) {
          for (let x = 0; x < GRID_N; x++) {
            const a = z * rowStride + x;
            const b = a + 1;
            const c = a + rowStride;
            const d = c + 1;
            indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
            indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
          }
        }
        meshIndexCount = indices.length;

        meshVbo = gl3d.createBuffer();
        gl3d.bindBuffer(gl3d.ARRAY_BUFFER, meshVbo);
        gl3d.bufferData(gl3d.ARRAY_BUFFER, verts, gl3d.STATIC_DRAW);

        meshIbo = gl3d.createBuffer();
        gl3d.bindBuffer(gl3d.ELEMENT_ARRAY_BUFFER, meshIbo);
        gl3d.bufferData(gl3d.ELEMENT_ARRAY_BUFFER, indices, gl3d.STATIC_DRAW);

        heightTex3d = gl3d.createTexture();
        gl3d.bindTexture(gl3d.TEXTURE_2D, heightTex3d);
        gl3d.texParameteri(gl3d.TEXTURE_2D, gl3d.TEXTURE_MIN_FILTER, gl3d.NEAREST);
        gl3d.texParameteri(gl3d.TEXTURE_2D, gl3d.TEXTURE_MAG_FILTER, gl3d.NEAREST);
        gl3d.texParameteri(gl3d.TEXTURE_2D, gl3d.TEXTURE_WRAP_S, gl3d.CLAMP_TO_EDGE);
        gl3d.texParameteri(gl3d.TEXTURE_2D, gl3d.TEXTURE_WRAP_T, gl3d.CLAMP_TO_EDGE);

        gl3d.enable(gl3d.DEPTH_TEST);
        return true;
      } catch (err) {
        console.warn("WebGL 3D init failed:", err);
        gl3d = null;
        return false;
      }
    }

    function ensureRawFbo(size) {
      if (fboSize === size) return;
      fboSize = size;
      readBuf = new Uint8Array(size * size * 4);
      gl.bindTexture(gl.TEXTURE_2D, rawTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      gl.bindFramebuffer(gl.FRAMEBUFFER, rawFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rawTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function uploadPermTexture(pBytes) {
      const rgba = new Uint8Array(256 * 4);
      for (let i = 0; i < 256; i++) {
        rgba[i * 4] = pBytes[i];
        rgba[i * 4 + 3] = 255;
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, permTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    }

    function upload3DHeightmap(heightmap, size) {
      if (!gl3d || !heightmap) return;
      // Downsample slightly if > 512 for crisp fast 3D texture upload
      const targetSize = Math.min(size, 512);
      const step = size / targetSize;
      if (!heightPackBuf || heightTex3dSize !== targetSize) {
        heightPackBuf = new Uint8Array(targetSize * targetSize * 4);
        heightTex3dSize = targetSize;
      }
      for (let y = 0; y < targetSize; y++) {
        const sy = Math.min(size - 1, Math.floor(y * step));
        const rowOff = sy * size;
        const dstRow = y * targetSize;
        for (let x = 0; x < targetSize; x++) {
          const sx = Math.min(size - 1, Math.floor(x * step));
          const v16 = Math.round(heightmap[rowOff + sx] * 65535);
          const p = (dstRow + x) * 4;
          heightPackBuf[p] = (v16 >> 8) & 255;
          heightPackBuf[p + 1] = v16 & 255;
          heightPackBuf[p + 2] = 0;
          heightPackBuf[p + 3] = 255;
        }
      }
      gl3d.activeTexture(gl3d.TEXTURE0);
      gl3d.bindTexture(gl3d.TEXTURE_2D, heightTex3d);
      gl3d.texImage2D(gl3d.TEXTURE_2D, 0, gl3d.RGBA, targetSize, targetSize, 0, gl3d.RGBA, gl3d.UNSIGNED_BYTE, heightPackBuf);
    }

    function generateHeightmapWebGL(params, size) {
      const t0 = performance.now();
      ensureRawFbo(size);

      const { p } = buildPermutation(params.seed);
      uploadPermTexture(p);
      const offsets = buildOctaveOffsets(params.seed, 8);

      gl.bindFramebuffer(gl.FRAMEBUFFER, rawFbo);
      gl.viewport(0, 0, size, size);
      gl.useProgram(progNoise);

      const aPos = gl.getAttribLocation(progNoise, "aPos");
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform1i(gl.getUniformLocation(progNoise, "uPermTex"), 0);
      gl.uniform1i(gl.getUniformLocation(progNoise, "uAlgorithm"), algoToInt(params.algorithm));
      gl.uniform1f(gl.getUniformLocation(progNoise, "uScale"), Math.max(0.05, params.scale));
      gl.uniform1i(gl.getUniformLocation(progNoise, "uOctaves"), Math.max(1, Math.min(8, params.octaves | 0)));
      gl.uniform1f(gl.getUniformLocation(progNoise, "uPersistence"), params.persistence);
      gl.uniform1f(gl.getUniformLocation(progNoise, "uLacunarity"), params.lacunarity);
      gl.uniform2fv(gl.getUniformLocation(progNoise, "uOffsets"), offsets);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, readBuf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const total = size * size;
      if (!cachedHeightmap || cachedHeightmap.length !== total) {
        cachedHeightmap = new Float32Array(total);
      }
      cachedSize = size;

      let min16 = 65535;
      let max16 = 0;
      for (let i = 0, j = 0; i < total; i++, j += 4) {
        const v = (readBuf[j] << 8) | readBuf[j + 1];
        if (v < min16) min16 = v;
        if (v > max16) max16 = v;
      }

      const range = max16 - min16;
      cachedMinEnc = min16 / 65535.0;
      cachedMaxEnc = max16 / 65535.0;

      let sumNorm = 0;
      let waterCount = 0;
      const waterLevel = params.waterLevel;

      if (range > 0) {
        const invRange = 1.0 / range;
        // WebGL readPixels row 0 is bottom -> flip vertically so row 0 is top
        for (let y = 0; y < size; y++) {
          const srcRow = (size - 1 - y) * size;
          const dstRow = y * size;
          for (let x = 0; x < size; x++) {
            const pIdx = (srcRow + x) * 4;
            const v = (readBuf[pIdx] << 8) | readBuf[pIdx + 1];
            const norm = (v - min16) * invRange;
            cachedHeightmap[dstRow + x] = norm;
            sumNorm += norm;
            if (norm <= waterLevel) waterCount++;
          }
        }
      } else {
        cachedHeightmap.fill(0.5);
        sumNorm = 0.5 * total;
        waterCount = 0.5 <= waterLevel ? total : 0;
      }

      lastCalcMs = performance.now() - t0;
      upload3DHeightmap(cachedHeightmap, size);

      return {
        minElevation: range > 0 ? 0.0 : 0.5,
        maxElevation: range > 0 ? 1.0 : 0.5,
        averageElevation: sumNorm / total,
        waterCoveragePercent: (waterCount / total) * 100.0,
        calculationTimeMs: lastCalcMs
      };
    }

    function renderColorWebGL(params, isColored, smooth, targetSize) {
      if (canvas2d.width !== targetSize || canvas2d.height !== targetSize) {
        canvas2d.width = targetSize;
        canvas2d.height = targetSize;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, targetSize, targetSize);
      gl.useProgram(progColor);

      const aPos = gl.getAttribLocation(progColor, "aPos");
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, rawTex);
      gl.uniform1i(gl.getUniformLocation(progColor, "uRawTex"), 0);
      gl.uniform1f(gl.getUniformLocation(progColor, "uMinEnc"), cachedMinEnc);
      gl.uniform1f(gl.getUniformLocation(progColor, "uMaxEnc"), cachedMaxEnc);

      const water = params.waterLevel;
      const sand = Math.max(water, params.sandLevel);
      const grass = Math.max(sand, params.grassLevel);
      const rock = Math.max(grass, params.rockLevel);
      const snow = Math.max(rock, params.snowLevel);

      gl.uniform1f(gl.getUniformLocation(progColor, "uWater"), water);
      gl.uniform1f(gl.getUniformLocation(progColor, "uSand"), sand);
      gl.uniform1f(gl.getUniformLocation(progColor, "uGrass"), grass);
      gl.uniform1f(gl.getUniformLocation(progColor, "uRock"), rock);
      gl.uniform1f(gl.getUniformLocation(progColor, "uSnow"), snow);
      gl.uniform1f(gl.getUniformLocation(progColor, "uSmooth"), smooth ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(progColor, "uColored"), isColored ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    function generateHeightmapCPU(params, size) {
      const t0 = performance.now();
      const total = size * size;
      if (!cachedHeightmap || cachedHeightmap.length !== total) {
        cachedHeightmap = new Float32Array(total);
      }
      cachedSize = size;

      const { perm } = buildPermutation(params.seed);
      const offsets = buildOctaveOffsets(params.seed, 8);
      const octaves = Math.max(1, Math.min(8, params.octaves | 0));
      const scale = Math.max(0.05, params.scale);
      const persistence = params.persistence;
      const lacunarity = params.lacunarity;
      const algo = algoToInt(params.algorithm);
      const invSize = 1.0 / size;

      let minVal = Infinity;
      let maxVal = -Infinity;

      for (let y = 0; y < size; y++) {
        const ny = y * invSize;
        const row = y * size;
        for (let x = 0; x < size; x++) {
          const nx = x * invSize;
          let amp = 1.0, freq = scale, sum = 0.0, maxAmp = 0.0;
          for (let o = 0; o < octaves; o++) {
            const sx = nx * freq + offsets[o * 2];
            const sy = ny * freq + offsets[o * 2 + 1];
            let s;
            if (algo === 0) s = perlin2D_CPU(sx, sy, perm);
            else if (algo === 1) s = simplex2D_CPU(sx, sy, perm);
            else if (algo === 2) s = worley2D_CPU(sx, sy, perm, o * 31);
            else s = value2D_CPU(sx, sy, perm);
            sum += s * amp;
            maxAmp += amp;
            amp *= persistence;
            freq *= lacunarity;
          }
          const v = sum / maxAmp;
          cachedHeightmap[row + x] = v;
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }

      const range = maxVal - minVal;
      let sumNorm = 0;
      let waterCount = 0;
      const waterLevel = params.waterLevel;

      if (range > 1e-6) {
        const invRange = 1.0 / range;
        for (let i = 0; i < total; i++) {
          const norm = (cachedHeightmap[i] - minVal) * invRange;
          cachedHeightmap[i] = norm;
          sumNorm += norm;
          if (norm <= waterLevel) waterCount++;
        }
      } else {
        cachedHeightmap.fill(0.5);
        sumNorm = 0.5 * total;
        waterCount = 0.5 <= waterLevel ? total : 0;
      }

      lastCalcMs = performance.now() - t0;
      upload3DHeightmap(cachedHeightmap, size);
      return {
        minElevation: range > 1e-6 ? 0.0 : 0.5,
        maxElevation: range > 1e-6 ? 1.0 : 0.5,
        averageElevation: sumNorm / total,
        waterCoveragePercent: (waterCount / total) * 100.0,
        calculationTimeMs: lastCalcMs
      };
    }

    function renderColorToCanvas2D(targetCanvas, heightmap, size, params, isColored, smooth) {
      if (targetCanvas.width !== size || targetCanvas.height !== size) {
        targetCanvas.width = size;
        targetCanvas.height = size;
      }
      const ctx = targetCanvas.getContext("2d");
      const img = ctx.createImageData(size, size);
      const data = img.data;
      const total = size * size;

      if (!isColored) {
        for (let i = 0, p = 0; i < total; i++, p += 4) {
          const v = Math.max(0, Math.min(255, Math.round(heightmap[i] * 255)));
          data[p] = v;
          data[p + 1] = v;
          data[p + 2] = v;
          data[p + 3] = 255;
        }
      } else {
        const water = params.waterLevel;
        const sand = Math.max(water, params.sandLevel);
        const grass = Math.max(sand, params.grassLevel);
        const rock = Math.max(grass, params.rockLevel);
        const snow = Math.max(rock, params.snowLevel);
        for (let i = 0, p = 0; i < total; i++, p += 4) {
          evalBiomeColorCPU(heightmap[i], water, sand, grass, rock, snow, smooth, data, p);
        }
      }
      ctx.putImageData(img, 0, 0);
    }

    function recalculateMetrics(waterLevel) {
      if (!cachedHeightmap || cachedHeightmap.length === 0) {
        return { minElevation: 0, maxElevation: 1, averageElevation: 0.5, waterCoveragePercent: 0, calculationTimeMs: lastCalcMs };
      }
      let minVal = Infinity, maxVal = -Infinity, sum = 0, waterCount = 0;
      const len = cachedHeightmap.length;
      for (let i = 0; i < len; i++) {
        const v = cachedHeightmap[i];
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
        sum += v;
        if (v <= waterLevel) waterCount++;
      }
      return {
        minElevation: minVal,
        maxElevation: maxVal,
        averageElevation: sum / len,
        waterCoveragePercent: (waterCount / len) * 100.0,
        calculationTimeMs: lastCalcMs
      };
    }

    function render3D(params, isColored, smooth, camera) {
      if (!gl3d || !heightTex3dSize) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(canvas3d.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas3d.clientHeight * dpr));
      if (canvas3d.width !== w || canvas3d.height !== h) {
        canvas3d.width = w;
        canvas3d.height = h;
      }

      gl3d.viewport(0, 0, w, h);
      gl3d.clearColor(0, 0, 0, 0);
      gl3d.clear(gl3d.COLOR_BUFFER_BIT | gl3d.DEPTH_BUFFER_BIT);

      const proj = mat4Perspective((42 * Math.PI) / 180, w / h, 0.05, 50.0);
      const dist = camera.distance;
      const pitch = camera.pitch;
      const yaw = camera.yaw;
      const eye = [
        dist * Math.cos(pitch) * Math.sin(yaw),
        dist * Math.sin(pitch),
        dist * Math.cos(pitch) * Math.cos(yaw)
      ];
      const view = mat4LookAt(eye, [0, 0.05, 0], [0, 1, 0]);
      const mvp = mat4Multiply(proj, view);

      gl3d.useProgram(prog3d);
      const aGridUv = gl3d.getAttribLocation(prog3d, "aGridUv");
      gl3d.bindBuffer(gl3d.ARRAY_BUFFER, meshVbo);
      gl3d.enableVertexAttribArray(aGridUv);
      gl3d.vertexAttribPointer(aGridUv, 2, gl3d.FLOAT, false, 0, 0);
      gl3d.bindBuffer(gl3d.ELEMENT_ARRAY_BUFFER, meshIbo);

      gl3d.activeTexture(gl3d.TEXTURE0);
      gl3d.bindTexture(gl3d.TEXTURE_2D, heightTex3d);
      gl3d.uniform1i(gl3d.getUniformLocation(prog3d, "uHeightTex"), 0);
      gl3d.uniformMatrix4fv(gl3d.getUniformLocation(prog3d, "uMvp"), false, mvp);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uHeightScale"), 0.72);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uWaterLevel"), isColored ? params.waterLevel : 0.0);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uTexelStep"), 1.0 / heightTex3dSize);

      const water = params.waterLevel;
      const sand = Math.max(water, params.sandLevel);
      const grass = Math.max(sand, params.grassLevel);
      const rock = Math.max(grass, params.rockLevel);
      const snow = Math.max(rock, params.snowLevel);

      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uWater"), water);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uSand"), sand);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uGrass"), grass);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uRock"), rock);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uSnow"), snow);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uSmooth"), smooth ? 1.0 : 0.0);
      gl3d.uniform1f(gl3d.getUniformLocation(prog3d, "uColored"), isColored ? 1.0 : 0.0);

      gl3d.drawElements(gl3d.TRIANGLES, meshIndexCount, gl3d.UNSIGNED_SHORT, 0);
    }

    // Export at arbitrary target resolution (256..2048) without disturbing preview state
    function renderExportCanvas(params, resolution, isColored, smooth) {
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = resolution;
      exportCanvas.height = resolution;

      if (gl) {
        const expGl = exportCanvas.getContext("webgl", { preserveDrawingBuffer: true, antialias: false, alpha: false });
        if (expGl) {
          try {
            const pNoise = createProgram(expGl, VS_QUAD, FS_NOISE_RAW);
            const pColor = createProgram(expGl, VS_QUAD, FS_COLORIZE);
            const qBuf = expGl.createBuffer();
            expGl.bindBuffer(expGl.ARRAY_BUFFER, qBuf);
            expGl.bufferData(expGl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), expGl.STATIC_DRAW);

            const { p } = buildPermutation(params.seed);
            const rgbaPerm = new Uint8Array(256 * 4);
            for (let i = 0; i < 256; i++) { rgbaPerm[i * 4] = p[i]; rgbaPerm[i * 4 + 3] = 255; }
            const pTex = expGl.createTexture();
            expGl.activeTexture(expGl.TEXTURE0);
            expGl.bindTexture(expGl.TEXTURE_2D, pTex);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_MIN_FILTER, expGl.NEAREST);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_MAG_FILTER, expGl.NEAREST);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_WRAP_S, expGl.REPEAT);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_WRAP_T, expGl.CLAMP_TO_EDGE);
            expGl.texImage2D(expGl.TEXTURE_2D, 0, expGl.RGBA, 256, 1, 0, expGl.RGBA, expGl.UNSIGNED_BYTE, rgbaPerm);

            const rTex = expGl.createTexture();
            expGl.bindTexture(expGl.TEXTURE_2D, rTex);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_MIN_FILTER, expGl.NEAREST);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_MAG_FILTER, expGl.NEAREST);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_WRAP_S, expGl.CLAMP_TO_EDGE);
            expGl.texParameteri(expGl.TEXTURE_2D, expGl.TEXTURE_WRAP_T, expGl.CLAMP_TO_EDGE);
            expGl.texImage2D(expGl.TEXTURE_2D, 0, expGl.RGBA, resolution, resolution, 0, expGl.RGBA, expGl.UNSIGNED_BYTE, null);

            const fbo = expGl.createFramebuffer();
            expGl.bindFramebuffer(expGl.FRAMEBUFFER, fbo);
            expGl.framebufferTexture2D(expGl.FRAMEBUFFER, expGl.COLOR_ATTACHMENT0, expGl.TEXTURE_2D, rTex, 0);

            expGl.viewport(0, 0, resolution, resolution);
            expGl.useProgram(pNoise);
            const locPos1 = expGl.getAttribLocation(pNoise, "aPos");
            expGl.enableVertexAttribArray(locPos1);
            expGl.vertexAttribPointer(locPos1, 2, expGl.FLOAT, false, 0, 0);
            expGl.activeTexture(expGl.TEXTURE0);
            expGl.bindTexture(expGl.TEXTURE_2D, pTex);
            expGl.uniform1i(expGl.getUniformLocation(pNoise, "uPermTex"), 0);
            expGl.uniform1i(expGl.getUniformLocation(pNoise, "uAlgorithm"), algoToInt(params.algorithm));
            expGl.uniform1f(expGl.getUniformLocation(pNoise, "uScale"), Math.max(0.05, params.scale));
            expGl.uniform1i(expGl.getUniformLocation(pNoise, "uOctaves"), Math.max(1, Math.min(8, params.octaves | 0)));
            expGl.uniform1f(expGl.getUniformLocation(pNoise, "uPersistence"), params.persistence);
            expGl.uniform1f(expGl.getUniformLocation(pNoise, "uLacunarity"), params.lacunarity);
            expGl.uniform2fv(expGl.getUniformLocation(pNoise, "uOffsets"), buildOctaveOffsets(params.seed, 8));
            expGl.drawArrays(expGl.TRIANGLE_STRIP, 0, 4);

            const buf = new Uint8Array(resolution * resolution * 4);
            expGl.readPixels(0, 0, resolution, resolution, expGl.RGBA, expGl.UNSIGNED_BYTE, buf);
            let min16 = 65535, max16 = 0;
            for (let j = 0; j < buf.length; j += 4) {
              const v = (buf[j] << 8) | buf[j + 1];
              if (v < min16) min16 = v;
              if (v > max16) max16 = v;
            }

            expGl.bindFramebuffer(expGl.FRAMEBUFFER, null);
            expGl.viewport(0, 0, resolution, resolution);
            expGl.useProgram(pColor);
            const locPos2 = expGl.getAttribLocation(pColor, "aPos");
            expGl.enableVertexAttribArray(locPos2);
            expGl.vertexAttribPointer(locPos2, 2, expGl.FLOAT, false, 0, 0);
            expGl.activeTexture(expGl.TEXTURE0);
            expGl.bindTexture(expGl.TEXTURE_2D, rTex);
            expGl.uniform1i(expGl.getUniformLocation(pColor, "uRawTex"), 0);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uMinEnc"), min16 / 65535.0);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uMaxEnc"), max16 / 65535.0);
            const water = params.waterLevel;
            const sand = Math.max(water, params.sandLevel);
            const grass = Math.max(sand, params.grassLevel);
            const rock = Math.max(grass, params.rockLevel);
            const snow = Math.max(rock, params.snowLevel);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uWater"), water);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uSand"), sand);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uGrass"), grass);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uRock"), rock);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uSnow"), snow);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uSmooth"), smooth ? 1.0 : 0.0);
            expGl.uniform1f(expGl.getUniformLocation(pColor, "uColored"), isColored ? 1.0 : 0.0);
            expGl.drawArrays(expGl.TRIANGLE_STRIP, 0, 4);
            expGl.finish();
            // Copy to a clean 2D canvas and release the temporary WebGL context immediately
            const out2d = document.createElement("canvas");
            out2d.width = resolution;
            out2d.height = resolution;
            out2d.getContext("2d").drawImage(exportCanvas, 0, 0);
            const loseCtx = expGl.getExtension("WEBGL_lose_context");
            if (loseCtx) loseCtx.loseContext();
            return out2d;
          } catch (e) {
            console.warn("WebGL export fallback to CPU:", e);
          }
        }
      }

      // CPU fallback export
      const prevMap = cachedHeightmap;
      const prevSize = cachedSize;
      const prevMs = lastCalcMs;
      generateHeightmapCPU(params, resolution);
      renderColorToCanvas2D(exportCanvas, cachedHeightmap, resolution, params, isColored, smooth);
      cachedHeightmap = prevMap;
      cachedSize = prevSize;
      lastCalcMs = prevMs;
      return exportCanvas;
    }

    initWebGL2D();
    const has3D = initWebGL3D();

    return {
      getBackend: () => backend,
      supports3D: () => has3D,

      generate(params, size, isColored, smooth) {
        const metrics = gl
          ? generateHeightmapWebGL(params, size)
          : generateHeightmapCPU(params, size);

        if (gl) {
          renderColorWebGL(params, isColored, smooth, size);
        } else {
          renderColorToCanvas2D(canvas2d, cachedHeightmap, size, params, isColored, smooth);
        }
        return metrics;
      },

      recolor(params, isColored, smooth) {
        if (!cachedHeightmap || cachedSize <= 0) return null;
        if (gl) {
          renderColorWebGL(params, isColored, smooth, cachedSize);
        } else {
          renderColorToCanvas2D(canvas2d, cachedHeightmap, cachedSize, params, isColored, smooth);
        }
        return recalculateMetrics(params.waterLevel);
      },

      renderPreviewToCanvas(targetCanvas, params, isColored, smooth) {
        if (!cachedHeightmap || cachedSize <= 0) return;
        renderColorToCanvas2D(targetCanvas, cachedHeightmap, cachedSize, params, isColored, smooth);
      },

      render3D,
      renderExportCanvas
    };
  }

  return { createEngine };
})();
