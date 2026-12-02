// Built-in presets ported from NoiseStudio WPF PresetService.cs + localStorage persistence
window.NoiseStudioPresets = (() => {
  const STORAGE_KEY = "noise_studio_custom_presets_v1";

  const BUILT_IN_PRESETS = [
    {
      name: "Archipelago Island",
      isBuiltIn: true,
      parameters: {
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
      }
    },
    {
      name: "Alpine Peaks",
      isBuiltIn: true,
      parameters: {
        algorithm: "Simplex",
        seed: 4096,
        scale: 5.2,
        octaves: 7,
        persistence: 0.58,
        lacunarity: 2.25,
        waterLevel: 0.16,
        sandLevel: 0.21,
        grassLevel: 0.42,
        rockLevel: 0.68,
        snowLevel: 0.80
      }
    },
    {
      name: "Desert Dunes",
      isBuiltIn: true,
      parameters: {
        algorithm: "Value",
        seed: 7721,
        scale: 4.5,
        octaves: 4,
        persistence: 0.40,
        lacunarity: 1.85,
        waterLevel: 0.06,
        sandLevel: 0.76,
        grassLevel: 0.82,
        rockLevel: 0.94,
        snowLevel: 0.99
      }
    },
    {
      name: "Cellular Caves",
      isBuiltIn: true,
      parameters: {
        algorithm: "Worley",
        seed: 9001,
        scale: 6.5,
        octaves: 3,
        persistence: 0.45,
        lacunarity: 2.0,
        waterLevel: 0.28,
        sandLevel: 0.36,
        grassLevel: 0.50,
        rockLevel: 0.84,
        snowLevel: 0.95
      }
    }
  ];

  function loadAll() {
    const list = BUILT_IN_PRESETS.map((p) => ({
      name: p.name,
      isBuiltIn: true,
      parameters: { ...p.parameters }
    }));

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const p of parsed) {
            if (p && typeof p.name === "string" && p.parameters) {
              list.push({
                name: p.name,
                isBuiltIn: false,
                parameters: { ...p.parameters }
              });
            }
          }
        }
      }
    } catch {
      // Ignore malformed storage and keep built-in presets intact
    }

    return list;
  }

  function saveCustom(allPresets) {
    try {
      const customOnly = allPresets
        .filter((p) => !p.isBuiltIn)
        .map((p) => ({ name: p.name, parameters: { ...p.parameters } }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customOnly));
    } catch {
      // Ignore storage quota errors
    }
  }

  return { loadAll, saveCustom };
})();
