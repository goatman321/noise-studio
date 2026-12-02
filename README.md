# Noise Studio (Web)

Web port of **Noise Studio** — a procedural noise & terrain heightmap visualizer (originally developed in WPF/C# for CTU FEE IUR).

## Features

- **4 Procedural Noise Algorithms (fBm):** Perlin, Simplex, Worley / Cellular, and Value Noise
- **Real-Time WebGL Rendering:** GPU-accelerated noise generation & biome shader coloring (with automatic CPU Canvas2D fallback)
- **Interactive Biome Color Ramp:** Draggable elevation stops for Water, Sand, Grass, Rock, and Snow with Smooth / Stepped blending
- **Interactive 2D Viewport + 3D Terrain Preview:** Pan, cursor-centered zoom (25%–1600%), Colored / Grayscale toggle, and 3D shaded mesh orbit preview
- **Live Heightmap Metrics:** Min, Max, Average Elevation, Water Coverage %, and Calculation Time (ms)
- **Presets:** 4 built-in terrain presets (*Archipelago Island*, *Alpine Peaks*, *Desert Dunes*, *Cellular Caves*) + custom presets saved in `localStorage`
- **Image Export:** Render and download heightmaps & biome maps in `256×256` to `2048×2048` as PNG or JPEG
- **Themes & Localization:** Dark / Light themes, custom accent color (presets + hex/color picker), and 4 languages (English, Čeština, Deutsch, Español)

## Running Locally

No build step required — serve the directory with any static web server:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.
