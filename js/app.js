// Noise Studio Web — Main application controller
(() => {
  const { t, applyLanguage } = window.NoiseStudioI18n;
  const { loadAll: loadAllPresets, saveCustom: saveCustomPresets } = window.NoiseStudioPresets;

  const SETTINGS_STORAGE_KEY = "noise_studio_settings_v1";

  // ==================== APPLICATION STATE ====================
  const state = {
    params: {
      algorithm: "Perlin",
      seed: 1337,
      scale: 3.8,
      octaves: 6,
      persistence: 0.52,
      lacunarity: 2.05,
      waterLevel: 0.42,
      sandLevel: 0.49,
      grassLevel: 0.68,
      rockLevel: 0.82,
      snowLevel: 0.91
    },
    smoothTransitions: true,
    isColoredMode: true,
    is3DMode: false,
    activeTab: "visualizer", // 'visualizer' | 'export'
    previewResolution: 512,
    theme: "dark",
    accentHex: "#3B82F6",
    language: "en",
    // Viewport 2D pan/zoom
    zoom: 1.0,
    minZoom: 0.25,
    maxZoom: 16.0,
    panX: 0,
    panY: 0,
    // Viewport 3D orbit camera
    camera3d: { yaw: 0.65, pitch: 0.58, distance: 3.1 },
    // Export options
    exportResolution: 1024,
    exportColored: true,
    exportFormat: "png", // 'png' | 'jpeg'
    jpegQuality: 92,
    exportFileName: "noise_terrain",
    // Presets
    presets: [],
    selectedPresetIndex: 0
  };

  // ==================== DOM ELEMENTS ====================
  const el = {
    rendererBadge: document.getElementById("renderer-badge"),
    tabVisualizer: document.getElementById("tab-visualizer"),
    tabExport: document.getElementById("tab-export"),
    viewVisualizer: document.getElementById("view-visualizer"),
    viewExport: document.getElementById("view-export"),

    // Noise controls
    selectAlgorithm: document.getElementById("select-algorithm"),
    btnRandomizeSeed: document.getElementById("btn-randomize-seed"),
    inputSeed: document.getElementById("input-seed"),
    sliderSeed: document.getElementById("slider-seed"),
    inputScale: document.getElementById("input-scale"),
    sliderScale: document.getElementById("slider-scale"),
    inputOctaves: document.getElementById("input-octaves"),
    sliderOctaves: document.getElementById("slider-octaves"),
    inputPersistence: document.getElementById("input-persistence"),
    sliderPersistence: document.getElementById("slider-persistence"),
    inputLacunarity: document.getElementById("input-lacunarity"),
    sliderLacunarity: document.getElementById("slider-lacunarity"),

    // Biome controls
    checkSmooth: document.getElementById("check-smooth"),
    rampTrack: document.getElementById("ramp-track"),
    rampBar: document.getElementById("ramp-bar"),
    rampLabels: document.getElementById("ramp-labels"),
    rampThumbs: Array.from(document.querySelectorAll(".ramp-thumb")),
    rampSegLabels: Array.from(document.querySelectorAll(".ramp-seg-label")),
    inputWater: document.getElementById("input-water"),
    sliderWater: document.getElementById("slider-water"),
    inputSand: document.getElementById("input-sand"),
    sliderSand: document.getElementById("slider-sand"),
    inputGrass: document.getElementById("input-grass"),
    sliderGrass: document.getElementById("slider-grass"),
    inputRock: document.getElementById("input-rock"),
    sliderRock: document.getElementById("slider-rock"),
    inputSnow: document.getElementById("input-snow"),
    sliderSnow: document.getElementById("slider-snow"),

    // Presets
    presetNormalView: document.getElementById("preset-normal-view"),
    presetSaveView: document.getElementById("preset-save-view"),
    selectPreset: document.getElementById("select-preset"),
    btnOpenSavePreset: document.getElementById("btn-open-save-preset"),
    btnDeletePreset: document.getElementById("btn-delete-preset"),
    inputPresetName: document.getElementById("input-preset-name"),
    btnConfirmSavePreset: document.getElementById("btn-confirm-save-preset"),
    btnCancelSavePreset: document.getElementById("btn-cancel-save-preset"),

    // Visualizer
    viewportHost: document.getElementById("viewport-host"),
    mapTransformBox: document.getElementById("map-transform-box"),
    canvas2d: document.getElementById("canvas-2d"),
    canvas3d: document.getElementById("canvas-3d"),
    btnModeColored: document.getElementById("btn-mode-colored"),
    btnModeGrayscale: document.getElementById("btn-mode-grayscale"),
    viewDimToggle: document.getElementById("view-dim-toggle"),
    btnDim2d: document.getElementById("btn-dim-2d"),
    btnDim3d: document.getElementById("btn-dim-3d"),
    hint3d: document.getElementById("hint-3d"),
    generatingDot: document.getElementById("generating-dot"),
    metricMin: document.getElementById("metric-min"),
    metricMax: document.getElementById("metric-max"),
    metricAvg: document.getElementById("metric-avg"),
    metricWater: document.getElementById("metric-water"),
    metricTime: document.getElementById("metric-time"),
    btnResetView: document.getElementById("btn-reset-view"),
    zoomReadout: document.getElementById("zoom-readout"),
    btnZoomOut: document.getElementById("btn-zoom-out"),
    btnZoomIn: document.getElementById("btn-zoom-in"),

    // Export
    canvasExportPreview: document.getElementById("canvas-export-preview"),
    exportResCaption: document.getElementById("export-res-caption"),
    exportResolution: document.getElementById("export-resolution"),
    btnExportColored: document.getElementById("btn-export-colored"),
    btnExportGrayscale: document.getElementById("btn-export-grayscale"),
    btnFormatPng: document.getElementById("btn-format-png"),
    btnFormatJpeg: document.getElementById("btn-format-jpeg"),
    jpegQualityRow: document.getElementById("jpeg-quality-row"),
    sliderJpegQuality: document.getElementById("slider-jpeg-quality"),
    jpegQualityVal: document.getElementById("jpeg-quality-val"),
    exportFilename: document.getElementById("export-filename"),
    btnExportImage: document.getElementById("btn-export-image"),
    exportStatus: document.getElementById("export-status"),

    // Settings
    settingsModal: document.getElementById("settings-modal"),
    btnOpenSettings: document.getElementById("btn-open-settings"),
    btnCloseSettings: document.getElementById("btn-close-settings"),
    btnCloseSettingsX: document.getElementById("btn-close-settings-x"),
    btnThemeDark: document.getElementById("btn-theme-dark"),
    btnThemeLight: document.getElementById("btn-theme-light"),
    accentSwatches: Array.from(document.querySelectorAll(".swatch-btn")),
    activeAccentPreview: document.getElementById("active-accent-preview"),
    inputColorPicker: document.getElementById("input-color-picker"),
    inputCustomHex: document.getElementById("input-custom-hex"),
    btnApplyHex: document.getElementById("btn-apply-hex"),
    selectLanguage: document.getElementById("select-language"),
    selectPreviewRes: document.getElementById("select-preview-res")
  };

  // ==================== INITIALIZE ENGINE ====================
  const engine = window.NoiseEngine.createEngine(el.canvas2d, el.canvas3d);
  el.rendererBadge.textContent = engine.getBackend();
  if (!engine.supports3D()) {
    el.viewDimToggle.classList.add("hidden");
  }

  // ==================== HELPERS ====================
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function updateSliderFill(slider) {
    const min = parseFloat(slider.min);
    const max = parseFloat(slider.max);
    const val = parseFloat(slider.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    slider.style.setProperty("--pct", `${clamp(pct, 0, 100)}%`);
  }

  function parseHexColor(hexStr) {
    let raw = (hexStr || "").trim();
    if (!raw.startsWith("#")) raw = "#" + raw;
    if (!/^#[0-9a-fA-F]{6}$/.test(raw)) return null;
    return {
      hex: raw.toUpperCase(),
      r: parseInt(raw.slice(1, 3), 16),
      g: parseInt(raw.slice(3, 5), 16),
      b: parseInt(raw.slice(5, 7), 16)
    };
  }

  function shiftBrightness(rgb, delta) {
    const shift = (c) =>
      delta >= 0
        ? Math.round(clamp(c + (255 - c) * delta, 0, 255))
        : Math.round(clamp(c * (1 + delta), 0, 255));
    return `rgb(${shift(rgb.r)}, ${shift(rgb.g)}, ${shift(rgb.b)})`;
  }

  // ==================== THEME & SETTINGS PERSISTENCE ====================
  function applyTheme(mode) {
    state.theme = mode === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    el.btnThemeDark.classList.toggle("active", state.theme === "dark");
    el.btnThemeLight.classList.toggle("active", state.theme === "light");
    applyAccentColor(state.accentHex, false);
    saveSettings();
  }

  function applyAccentColor(hexStr, persist = true) {
    const parsed = parseHexColor(hexStr);
    if (!parsed) return false;

    state.accentHex = parsed.hex;
    const root = document.documentElement.style;
    const isDark = state.theme === "dark";
    const hover = shiftBrightness(parsed, isDark ? 0.16 : 0.12);
    const pressed = shiftBrightness(parsed, -0.15);
    const subtle = `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${isDark ? 0.17 : 0.13})`;
    const luminance = (0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b) / 255.0;
    const fg = luminance > 0.62 ? "#0F172A" : "#FFFFFF";

    root.setProperty("--accent", parsed.hex);
    root.setProperty("--accent-hover", hover);
    root.setProperty("--accent-pressed", pressed);
    root.setProperty("--accent-subtle", subtle);
    root.setProperty("--accent-fg", fg);

    el.activeAccentPreview.style.background = parsed.hex;
    el.inputColorPicker.value = parsed.hex;
    el.inputCustomHex.value = parsed.hex;
    el.inputCustomHex.classList.remove("invalid");

    el.accentSwatches.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.hex.toUpperCase() === parsed.hex);
    });

    if (persist) saveSettings();
    return true;
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({
          theme: state.theme,
          accentHex: state.accentHex,
          language: state.language,
          previewResolution: state.previewResolution
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s.theme === "light" || s.theme === "dark") state.theme = s.theme;
        if (typeof s.accentHex === "string" && parseHexColor(s.accentHex)) state.accentHex = s.accentHex;
        if (["en", "cs", "de", "es"].includes(s.language)) state.language = s.language;
        if ([256, 512, 768, 1024].includes(s.previewResolution)) state.previewResolution = s.previewResolution;
      }
    } catch {
      // Ignore malformed settings
    }
  }

  // ==================== SCHEDULING & RENDERING ====================
  let rafNoiseId = 0;
  let rafRecolorId = 0;

  function scheduleNoiseGeneration() {
    el.generatingDot.classList.remove("hidden");
    if (rafNoiseId) cancelAnimationFrame(rafNoiseId);
    rafNoiseId = requestAnimationFrame(() => {
      rafNoiseId = 0;
      const metrics = engine.generate(
        state.params,
        state.previewResolution,
        state.isColoredMode,
        state.smoothTransitions
      );
      updateMetricsUI(metrics);
      if (state.is3DMode) {
        engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
      }
      if (state.activeTab === "export") {
        refreshExportPreview();
      }
      el.generatingDot.classList.add("hidden");
    });
  }

  function scheduleRecolorOnly() {
    if (rafRecolorId) cancelAnimationFrame(rafRecolorId);
    rafRecolorId = requestAnimationFrame(() => {
      rafRecolorId = 0;
      const metrics = engine.recolor(state.params, state.isColoredMode, state.smoothTransitions);
      if (metrics) updateMetricsUI(metrics);
      if (state.is3DMode) {
        engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
      }
      if (state.activeTab === "export") {
        refreshExportPreview();
      }
    });
  }

  function updateMetricsUI(metrics) {
    if (!metrics) return;
    el.metricMin.textContent = metrics.minElevation.toFixed(3);
    el.metricMax.textContent = metrics.maxElevation.toFixed(3);
    el.metricAvg.textContent = metrics.averageElevation.toFixed(3);
    el.metricWater.textContent = `${metrics.waterCoveragePercent.toFixed(1)}%`;
    el.metricTime.textContent = `${metrics.calculationTimeMs.toFixed(1)} ms`;
  }

  // ==================== BIOME COLOR RAMP CUSTOM CONTROL ====================
  function getOrderedStops() {
    const p = state.params;
    const w = clamp(p.waterLevel, 0, 1);
    const s = clamp(p.sandLevel, w, 1);
    const g = clamp(p.grassLevel, s, 1);
    const r = clamp(p.rockLevel, g, 1);
    const sn = clamp(p.snowLevel, r, 1);
    return [w, s, g, r, sn];
  }

  function buildRampGradientCss(stops, smooth) {
    const [w, s, g, r, sn] = stops.map((v) => +(v * 100).toFixed(2));
    const eps = 0.05;
    if (smooth) {
      return `linear-gradient(to right,
        rgb(16,46,82) 0%,
        rgb(46,134,193) ${w}%,
        rgb(230,211,154) ${Math.min(100, w + eps)}%,
        rgb(214,186,116) ${s}%,
        rgb(86,152,66) ${Math.min(100, s + eps)}%,
        rgb(45,102,47) ${g}%,
        rgb(130,122,112) ${Math.min(100, g + eps)}%,
        rgb(84,80,76) ${r}%,
        rgb(152,160,168) ${Math.min(100, r + eps)}%,
        rgb(232,238,244) ${sn}%,
        rgb(255,255,255) 100%)`;
    }
    return `linear-gradient(to right,
      rgb(30,96,154) 0%, rgb(30,96,154) ${w}%,
      rgb(222,196,130) ${Math.min(100, w + eps)}%, rgb(222,196,130) ${s}%,
      rgb(64,125,54) ${Math.min(100, s + eps)}%, rgb(64,125,54) ${g}%,
      rgb(108,102,96) ${Math.min(100, g + eps)}%, rgb(108,102,96) ${r}%,
      rgb(218,226,234) ${Math.min(100, r + eps)}%, rgb(218,226,234) ${sn}%,
      rgb(248,251,255) ${Math.min(100, sn + eps)}%, rgb(255,255,255) 100%)`;
  }

  function updateBiomeRampVisuals() {
    const stops = getOrderedStops();
    el.rampBar.style.background = buildRampGradientCss(stops, state.smoothTransitions);

    const names = [
      t("Str_BiomeWater"),
      t("Str_BiomeSand"),
      t("Str_BiomeGrass"),
      t("Str_BiomeRock"),
      t("Str_BiomeSnow")
    ];

    stops.forEach((val, idx) => {
      const thumb = el.rampThumbs[idx];
      thumb.style.left = `${val * 100}%`;
      thumb.title = `${names[idx]}: ${val.toFixed(2)} (${Math.round(val * 100)}%)`;
      thumb.setAttribute("aria-valuenow", val.toFixed(2));
    });

    const trackWidth = el.rampLabels.clientWidth || 260;
    const segStarts = [0, stops[0], stops[1], stops[2], stops[3]];
    const segEnds = [stops[0], stops[1], stops[2], stops[3], 1];

    el.rampSegLabels.forEach((lbl, idx) => {
      const spanPx = (segEnds[idx] - segStarts[idx]) * trackWidth;
      if (spanPx < 24) {
        lbl.style.visibility = "hidden";
      } else {
        lbl.style.visibility = "visible";
        const midPct = ((segStarts[idx] + segEnds[idx]) * 0.5) * 100;
        lbl.style.left = `${clamp(midPct, 6, 94)}%`;
      }
    });
  }

  function setBiomeStop(idx, rawValue) {
    const stops = getOrderedStops();
    const minBound = idx > 0 ? stops[idx - 1] : 0;
    const maxBound = idx < 4 ? stops[idx + 1] : 1;
    const clamped = Math.round(clamp(rawValue, minBound, maxBound) * 1000) / 1000;

    const keys = ["waterLevel", "sandLevel", "grassLevel", "rockLevel", "snowLevel"];
    state.params[keys[idx]] = clamped;
    syncBiomeSlidersFromState();
    updateBiomeRampVisuals();
    scheduleRecolorOnly();
  }

  // Interactive drag on biome ramp
  let activeRampThumb = -1;

  function normXFromPointer(e) {
    const rect = el.rampTrack.getBoundingClientRect();
    return clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
  }

  el.rampTrack.addEventListener("pointerdown", (e) => {
    const thumbEl = e.target.closest(".ramp-thumb");
    const normX = normXFromPointer(e);

    if (thumbEl) {
      activeRampThumb = parseInt(thumbEl.dataset.stop, 10);
    } else {
      const stops = getOrderedStops();
      let bestDist = Infinity;
      activeRampThumb = 0;
      stops.forEach((s, i) => {
        const d = Math.abs(s - normX);
        if (d < bestDist) {
          bestDist = d;
          activeRampThumb = i;
        }
      });
    }

    el.rampTrack.setPointerCapture(e.pointerId);
    setBiomeStop(activeRampThumb, normX);
  });

  el.rampTrack.addEventListener("pointermove", (e) => {
    if (activeRampThumb < 0) return;
    setBiomeStop(activeRampThumb, normXFromPointer(e));
  });

  function endRampDrag() {
    activeRampThumb = -1;
  }
  el.rampTrack.addEventListener("pointerup", endRampDrag);
  el.rampTrack.addEventListener("pointercancel", endRampDrag);

  // Keyboard accessibility on ramp thumbs
  el.rampThumbs.forEach((thumb) => {
    thumb.addEventListener("keydown", (e) => {
      const idx = parseInt(thumb.dataset.stop, 10);
      const stops = getOrderedStops();
      const step = e.shiftKey ? 0.05 : 0.01;
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        setBiomeStop(idx, stops[idx] - step);
      } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        setBiomeStop(idx, stops[idx] + step);
      }
    });
  });

  // ==================== SYNC CONTROLS WITH STATE ====================
  function syncBiomeSlidersFromState() {
    const pairs = [
      [state.params.waterLevel, el.sliderWater, el.inputWater],
      [state.params.sandLevel, el.sliderSand, el.inputSand],
      [state.params.grassLevel, el.sliderGrass, el.inputGrass],
      [state.params.rockLevel, el.sliderRock, el.inputRock],
      [state.params.snowLevel, el.sliderSnow, el.inputSnow]
    ];
    for (const [val, slider, input] of pairs) {
      slider.value = val;
      updateSliderFill(slider);
      if (document.activeElement !== input) {
        input.value = val.toFixed(2);
      }
    }
  }

  function syncAllControlsFromState() {
    const p = state.params;
    el.selectAlgorithm.value = p.algorithm;

    el.sliderSeed.value = clamp(p.seed, 0, 99999);
    updateSliderFill(el.sliderSeed);
    el.inputSeed.value = p.seed;

    el.sliderScale.value = clamp(p.scale, 0.5, 20);
    updateSliderFill(el.sliderScale);
    el.inputScale.value = p.scale.toFixed(2);

    el.sliderOctaves.value = p.octaves;
    updateSliderFill(el.sliderOctaves);
    el.inputOctaves.value = p.octaves;

    el.sliderPersistence.value = p.persistence;
    updateSliderFill(el.sliderPersistence);
    el.inputPersistence.value = p.persistence.toFixed(2);

    el.sliderLacunarity.value = p.lacunarity;
    updateSliderFill(el.sliderLacunarity);
    el.inputLacunarity.value = p.lacunarity.toFixed(2);

    el.checkSmooth.checked = state.smoothTransitions;

    syncBiomeSlidersFromState();
    updateBiomeRampVisuals();
  }

  function bindNoiseSlider(slider, input, key, min, max, decimals, isInt = false) {
    slider.addEventListener("input", () => {
      const val = isInt ? Math.round(parseFloat(slider.value)) : Math.round(parseFloat(slider.value) * 100) / 100;
      state.params[key] = clamp(val, min, max);
      input.value = isInt ? String(state.params[key]) : state.params[key].toFixed(decimals);
      updateSliderFill(slider);
      scheduleNoiseGeneration();
    });

    input.addEventListener("change", () => {
      const parsed = parseFloat(input.value);
      if (Number.isNaN(parsed)) {
        input.value = isInt ? String(state.params[key]) : state.params[key].toFixed(decimals);
        return;
      }
      const val = isInt ? Math.round(parsed) : Math.round(parsed * 100) / 100;
      state.params[key] = clamp(val, min, max);
      slider.value = clamp(state.params[key], parseFloat(slider.min), parseFloat(slider.max));
      input.value = isInt ? String(state.params[key]) : state.params[key].toFixed(decimals);
      updateSliderFill(slider);
      scheduleNoiseGeneration();
    });
  }

  bindNoiseSlider(el.sliderSeed, el.inputSeed, "seed", 0, 999999, 0, true);
  bindNoiseSlider(el.sliderScale, el.inputScale, "scale", 0.5, 25.0, 2);
  bindNoiseSlider(el.sliderOctaves, el.inputOctaves, "octaves", 1, 8, 0, true);
  bindNoiseSlider(el.sliderPersistence, el.inputPersistence, "persistence", 0.1, 0.95, 2);
  bindNoiseSlider(el.sliderLacunarity, el.inputLacunarity, "lacunarity", 1.0, 4.0, 2);

  el.selectAlgorithm.addEventListener("change", () => {
    state.params.algorithm = el.selectAlgorithm.value;
    scheduleNoiseGeneration();
  });

  el.btnRandomizeSeed.addEventListener("click", () => {
    state.params.seed = Math.floor(Math.random() * 100000);
    el.sliderSeed.value = state.params.seed;
    el.inputSeed.value = state.params.seed;
    updateSliderFill(el.sliderSeed);
    scheduleNoiseGeneration();
  });

  el.checkSmooth.addEventListener("change", () => {
    state.smoothTransitions = el.checkSmooth.checked;
    updateBiomeRampVisuals();
    scheduleRecolorOnly();
  });

  // Biome sliders
  [
    [0, el.sliderWater, el.inputWater],
    [1, el.sliderSand, el.inputSand],
    [2, el.sliderGrass, el.inputGrass],
    [3, el.sliderRock, el.inputRock],
    [4, el.sliderSnow, el.inputSnow]
  ].forEach(([idx, slider, input]) => {
    slider.addEventListener("input", () => {
      setBiomeStop(idx, parseFloat(slider.value));
    });
    input.addEventListener("change", () => {
      const parsed = parseFloat(input.value);
      if (!Number.isNaN(parsed)) {
        setBiomeStop(idx, parsed);
      } else {
        syncBiomeSlidersFromState();
      }
    });
  });

  // ==================== PRESET MANAGEMENT ====================
  function renderPresetDropdown() {
    el.selectPreset.innerHTML = "";
    state.presets.forEach((preset, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = preset.name;
      el.selectPreset.appendChild(opt);
    });
    el.selectPreset.value = String(state.selectedPresetIndex);
    const active = state.presets[state.selectedPresetIndex];
    el.btnDeletePreset.disabled = !active || active.isBuiltIn;
  }

  function applyPreset(idx) {
    const preset = state.presets[idx];
    if (!preset) return;
    state.selectedPresetIndex = idx;
    const p = preset.parameters;
    state.params = {
      algorithm: p.algorithm,
      seed: p.seed,
      scale: p.scale,
      octaves: p.octaves,
      persistence: p.persistence,
      lacunarity: p.lacunarity,
      waterLevel: clamp(p.waterLevel, 0, 1),
      sandLevel: clamp(p.sandLevel, p.waterLevel, 1),
      grassLevel: clamp(p.grassLevel, p.sandLevel, 1),
      rockLevel: clamp(p.rockLevel, p.grassLevel, 1),
      snowLevel: clamp(p.snowLevel, p.rockLevel, 1)
    };
    renderPresetDropdown();
    syncAllControlsFromState();
    scheduleNoiseGeneration();
  }

  el.selectPreset.addEventListener("change", () => {
    applyPreset(parseInt(el.selectPreset.value, 10));
  });

  el.btnOpenSavePreset.addEventListener("click", () => {
    el.inputPresetName.value = "";
    el.btnConfirmSavePreset.disabled = true;
    el.presetNormalView.classList.add("hidden");
    el.presetSaveView.classList.remove("hidden");
    el.inputPresetName.focus();
  });

  el.inputPresetName.addEventListener("input", () => {
    el.btnConfirmSavePreset.disabled = el.inputPresetName.value.trim().length === 0;
  });

  el.inputPresetName.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !el.btnConfirmSavePreset.disabled) {
      el.btnConfirmSavePreset.click();
    } else if (e.key === "Escape") {
      el.btnCancelSavePreset.click();
    }
  });

  el.btnCancelSavePreset.addEventListener("click", () => {
    el.presetSaveView.classList.add("hidden");
    el.presetNormalView.classList.remove("hidden");
  });

  el.btnConfirmSavePreset.addEventListener("click", () => {
    const trimmed = el.inputPresetName.value.trim();
    if (!trimmed) return;

    const existingIdx = state.presets.findIndex(
      (p) => !p.isBuiltIn && p.name.toLowerCase() === trimmed.toLowerCase()
    );
    const snapshot = { ...state.params };

    if (existingIdx >= 0) {
      state.presets[existingIdx].parameters = snapshot;
      state.selectedPresetIndex = existingIdx;
    } else {
      state.presets.push({ name: trimmed, isBuiltIn: false, parameters: snapshot });
      state.selectedPresetIndex = state.presets.length - 1;
    }

    saveCustomPresets(state.presets);
    renderPresetDropdown();
    el.presetSaveView.classList.add("hidden");
    el.presetNormalView.classList.remove("hidden");
  });

  el.btnDeletePreset.addEventListener("click", () => {
    const active = state.presets[state.selectedPresetIndex];
    if (!active || active.isBuiltIn) return;
    const prevIdx = state.selectedPresetIndex;
    state.presets.splice(prevIdx, 1);
    saveCustomPresets(state.presets);
    applyPreset(clamp(prevIdx - 1, 0, state.presets.length - 1));
  });

  // ==================== VIEWPORT PAN / ZOOM & 3D ORBIT ====================
  function updateViewportTransform() {
    el.mapTransformBox.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
    el.canvas2d.classList.toggle("pixelated", state.zoom >= 2.5);
    const readoutPct = state.is3DMode
      ? Math.round((3.1 / state.camera3d.distance) * 100)
      : Math.round(state.zoom * 100);
    el.zoomReadout.textContent = `${readoutPct}%`;
    el.btnZoomIn.disabled = !state.is3DMode && state.zoom >= state.maxZoom - 0.001;
    el.btnZoomOut.disabled = !state.is3DMode && state.zoom <= state.minZoom + 0.001;
  }

  function resetView() {
    if (state.is3DMode) {
      state.camera3d = { yaw: 0.65, pitch: 0.58, distance: 3.1 };
      engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
    } else {
      state.zoom = 1.0;
      state.panX = 0;
      state.panY = 0;
    }
    updateViewportTransform();
  }

  function zoomByFactor(factor) {
    if (state.is3DMode) {
      state.camera3d.distance = clamp(state.camera3d.distance / factor, 1.4, 7.5);
      engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
    } else {
      state.zoom = clamp(state.zoom * factor, state.minZoom, state.maxZoom);
    }
    updateViewportTransform();
  }

  el.btnZoomIn.addEventListener("click", () => zoomByFactor(1.25));
  el.btnZoomOut.addEventListener("click", () => zoomByFactor(1 / 1.25));
  el.btnResetView.addEventListener("click", resetView);

  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let startYaw = 0;
  let startPitch = 0;

  el.viewportHost.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startPanX = state.panX;
    startPanY = state.panY;
    startYaw = state.camera3d.yaw;
    startPitch = state.camera3d.pitch;
    el.viewportHost.classList.add("dragging");
    el.viewportHost.setPointerCapture(e.pointerId);
  });

  el.viewportHost.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (state.is3DMode) {
      state.camera3d.yaw = startYaw - dx * 0.008;
      state.camera3d.pitch = clamp(startPitch + dy * 0.008, 0.12, 1.48);
      engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
    } else {
      state.panX = startPanX + dx;
      state.panY = startPanY + dy;
      updateViewportTransform();
    }
  });

  function endViewportDrag() {
    isDragging = false;
    el.viewportHost.classList.remove("dragging");
  }
  el.viewportHost.addEventListener("pointerup", endViewportDrag);
  el.viewportHost.addEventListener("pointercancel", endViewportDrag);
  el.viewportHost.addEventListener("dblclick", resetView);

  el.viewportHost.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      if (state.is3DMode) {
        state.camera3d.distance = clamp(state.camera3d.distance / factor, 1.4, 7.5);
        engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
        updateViewportTransform();
        return;
      }

      const oldZoom = state.zoom;
      const newZoom = clamp(oldZoom * factor, state.minZoom, state.maxZoom);
      if (Math.abs(newZoom - oldZoom) < 1e-6) return;

      const rect = el.viewportHost.getBoundingClientRect();
      const relX = e.clientX - (rect.left + rect.width * 0.5);
      const relY = e.clientY - (rect.top + rect.height * 0.5);
      const ratio = newZoom / oldZoom;

      state.panX = relX - (relX - state.panX) * ratio;
      state.panY = relY - (relY - state.panY) * ratio;
      state.zoom = newZoom;
      updateViewportTransform();
    },
    { passive: false }
  );

  // Colored / Grayscale & 2D / 3D toggles
  function setColorMode(colored) {
    state.isColoredMode = colored;
    el.btnModeColored.classList.toggle("active", colored);
    el.btnModeGrayscale.classList.toggle("active", !colored);
    scheduleRecolorOnly();
  }

  el.btnModeColored.addEventListener("click", () => setColorMode(true));
  el.btnModeGrayscale.addEventListener("click", () => setColorMode(false));

  function setDimensionMode(is3d) {
    if (is3d && !engine.supports3D()) return;
    state.is3DMode = is3d;
    el.btnDim2d.classList.toggle("active", !is3d);
    el.btnDim3d.classList.toggle("active", is3d);
    el.mapTransformBox.classList.toggle("hidden", is3d);
    el.canvas3d.classList.toggle("hidden", !is3d);
    el.hint3d.classList.toggle("hidden", !is3d);
    if (is3d) {
      engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
    }
    updateViewportTransform();
  }

  el.btnDim2d.addEventListener("click", () => setDimensionMode(false));
  el.btnDim3d.addEventListener("click", () => setDimensionMode(true));

  // ==================== TABS & EXPORT ====================
  function setActiveTab(tab) {
    state.activeTab = tab;
    const isVis = tab === "visualizer";
    el.tabVisualizer.classList.toggle("active", isVis);
    el.tabVisualizer.setAttribute("aria-selected", String(isVis));
    el.tabExport.classList.toggle("active", !isVis);
    el.tabExport.setAttribute("aria-selected", String(!isVis));
    el.viewVisualizer.classList.toggle("hidden", !isVis);
    el.viewExport.classList.toggle("hidden", isVis);
    if (!isVis) {
      refreshExportPreview();
    } else if (state.is3DMode) {
      engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
    }
  }

  el.tabVisualizer.addEventListener("click", () => setActiveTab("visualizer"));
  el.tabExport.addEventListener("click", () => setActiveTab("export"));

  function refreshExportPreview() {
    engine.renderPreviewToCanvas(
      el.canvasExportPreview,
      state.params,
      state.exportColored,
      state.smoothTransitions
    );
  }

  el.exportResolution.addEventListener("change", () => {
    state.exportResolution = parseInt(el.exportResolution.value, 10);
    el.exportResCaption.textContent = `${state.exportResolution} × ${state.exportResolution} px`;
  });

  el.btnExportColored.addEventListener("click", () => {
    state.exportColored = true;
    el.btnExportColored.classList.add("active");
    el.btnExportGrayscale.classList.remove("active");
    refreshExportPreview();
  });

  el.btnExportGrayscale.addEventListener("click", () => {
    state.exportColored = false;
    el.btnExportGrayscale.classList.add("active");
    el.btnExportColored.classList.remove("active");
    refreshExportPreview();
  });

  function setExportFormat(fmt) {
    state.exportFormat = fmt;
    el.btnFormatPng.classList.toggle("active", fmt === "png");
    el.btnFormatJpeg.classList.toggle("active", fmt === "jpeg");
    el.jpegQualityRow.classList.toggle("hidden", fmt !== "jpeg");
  }

  el.btnFormatPng.addEventListener("click", () => setExportFormat("png"));
  el.btnFormatJpeg.addEventListener("click", () => setExportFormat("jpeg"));

  el.sliderJpegQuality.addEventListener("input", () => {
    state.jpegQuality = parseInt(el.sliderJpegQuality.value, 10);
    el.jpegQualityVal.textContent = `${state.jpegQuality}%`;
    updateSliderFill(el.sliderJpegQuality);
  });

  el.exportFilename.addEventListener("input", () => {
    state.exportFileName = el.exportFilename.value;
    el.btnExportImage.disabled = state.exportFileName.trim().length === 0;
  });

  el.btnExportImage.addEventListener("click", () => {
    const rawName = (el.exportFilename.value || "noise_terrain").trim().replace(/[\\/:*?"<>|]/g, "_");
    const ext = state.exportFormat === "jpeg" ? ".jpg" : ".png";
    const cleanBase = rawName.replace(/\.(png|jpe?g)$/i, "");
    const downloadName = cleanBase + ext;
    const mime = state.exportFormat === "jpeg" ? "image/jpeg" : "image/png";

    el.btnExportImage.disabled = true;
    el.btnExportImage.textContent = t("Str_Exporting");
    el.exportStatus.classList.add("hidden");

    requestAnimationFrame(() => {
      const t0 = performance.now();
      try {
        const exportCanvas = engine.renderExportCanvas(
          state.params,
          state.exportResolution,
          state.exportColored,
          state.smoothTransitions
        );
        const quality = state.exportFormat === "jpeg" ? state.jpegQuality / 100 : undefined;

        exportCanvas.toBlob((blob) => {
          const elapsed = Math.round(performance.now() - t0);
          if (!blob) {
            el.exportStatus.textContent = `${t("Str_ExportError")} Failed to encode image.`;
            el.exportStatus.classList.add("error");
            el.exportStatus.classList.remove("hidden");
          } else {
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = downloadName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);

            el.exportStatus.textContent = `${t("Str_ExportSuccess")} ${downloadName} (${state.exportResolution}×${state.exportResolution}, ${elapsed} ms)`;
            el.exportStatus.classList.remove("error");
            el.exportStatus.classList.remove("hidden");
          }
          el.btnExportImage.disabled = false;
          el.btnExportImage.textContent = t("Str_ExportButton");
        }, mime, quality);
      } catch (err) {
        el.exportStatus.textContent = `${t("Str_ExportError")} ${err.message}`;
        el.exportStatus.classList.add("error");
        el.exportStatus.classList.remove("hidden");
        el.btnExportImage.disabled = false;
        el.btnExportImage.textContent = t("Str_ExportButton");
      }
    });
  });

  // ==================== SETTINGS MODAL ====================
  function openSettings() {
    el.settingsModal.classList.remove("hidden");
  }

  function closeSettings() {
    el.settingsModal.classList.add("hidden");
  }

  el.btnOpenSettings.addEventListener("click", openSettings);
  el.btnCloseSettings.addEventListener("click", closeSettings);
  el.btnCloseSettingsX.addEventListener("click", closeSettings);
  el.settingsModal.addEventListener("click", (e) => {
    if (e.target === el.settingsModal) closeSettings();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el.settingsModal.classList.contains("hidden")) {
      closeSettings();
    }
  });

  el.btnThemeDark.addEventListener("click", () => applyTheme("dark"));
  el.btnThemeLight.addEventListener("click", () => applyTheme("light"));

  el.accentSwatches.forEach((btn) => {
    btn.addEventListener("click", () => applyAccentColor(btn.dataset.hex));
  });

  el.inputColorPicker.addEventListener("input", () => {
    applyAccentColor(el.inputColorPicker.value);
  });

  el.inputCustomHex.addEventListener("input", () => {
    el.inputCustomHex.classList.remove("invalid");
  });

  el.btnApplyHex.addEventListener("click", () => {
    if (!applyAccentColor(el.inputCustomHex.value)) {
      el.inputCustomHex.classList.add("invalid");
    }
  });

  el.inputCustomHex.addEventListener("keydown", (e) => {
    if (e.key === "Enter") el.btnApplyHex.click();
  });

  el.selectLanguage.addEventListener("change", () => {
    state.language = el.selectLanguage.value;
    applyLanguage(state.language);
    updateBiomeRampVisuals();
    saveSettings();
  });

  el.selectPreviewRes.addEventListener("change", () => {
    state.previewResolution = parseInt(el.selectPreviewRes.value, 10);
    saveSettings();
    scheduleNoiseGeneration();
  });

  window.addEventListener("resize", () => {
    updateBiomeRampVisuals();
    if (state.is3DMode) {
      engine.render3D(state.params, state.isColoredMode, state.smoothTransitions, state.camera3d);
    }
  });

  // ==================== BOOTSTRAP ====================
  loadSettings();
  applyLanguage(state.language);
  el.selectLanguage.value = state.language;
  el.selectPreviewRes.value = String(state.previewResolution);
  applyTheme(state.theme);
  applyAccentColor(state.accentHex, false);
  updateSliderFill(el.sliderJpegQuality);

  state.presets = loadAllPresets();
  applyPreset(0);
  updateViewportTransform();
})();
