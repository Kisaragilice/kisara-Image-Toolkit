# Pixora

> **Free image tools. No uploads.**
>
> **Your pixels stay with you.**

Pixora is a local-first image toolkit for preparing, editing, inspecting and exporting images directly in the browser. It is designed for people who want capable image utilities without sending their files to an image-processing service.

[Open Pixora](https://pixora.alihankarakus.com/) · [Features](https://pixora.alihankarakus.com/?page=features) · [Privacy](https://pixora.alihankarakus.com/?page=privacy)

## Screenshots

### The workspace

![Pixora local-first image workspace](docs/screenshots/workspace.png)

### Features

![Pixora features page](docs/screenshots/features.png)

### Privacy

![Pixora privacy page](docs/screenshots/privacy.png)

## Features

### Core

- Drag and drop, file picker, multi-image selection and paste upload
- PNG, JPEG, WebP, AVIF and SVG input support
- Resize, crop, rotate, flip, aspect ratio and canvas resize
- Canvas background color, quality control and PNG/JPG/WebP/AVIF conversion

### Edit

- Brightness, contrast, saturation, exposure, hue and temperature
- Blur, sharpen, grayscale, sepia, invert, pixelate and vignette
- Zoom, fit-to-screen, undo/redo and before/after comparison

### Advanced

- EXIF, GPS and application metadata removal during canvas export
- Image to Base64 and Base64 to image conversion
- Local color picker, dominant colors, palette extraction and histogram
- SVG rasterization, ICO generation and multi-size favicon generation

### Social and Web

- YouTube thumbnail, Instagram post and Instagram story presets
- X/Twitter image, Discord icon and GitHub social preview presets
- Open Graph image preset

### Local workflow

- Worker-backed batch processing and ZIP export
- Local background removal with WebGPU/WASM fallback
- Save and reopen editable `.pixora` project files containing source images and settings
- Responsive dark-first workspace with keyboard-accessible controls

## Local First

### No upload step

Pixora reads files through the browser File API. Canvas, Web Workers, WASM and WebGPU perform the processing on the device. The result is returned as a local Blob and downloaded directly by the browser.

### No hidden backend

There is no Pixora image backend, account system, image history, analytics layer, tracking pixel or advertising identifier. The current workspace is temporary and memory-only until you explicitly download a `.pixora` project file.

### Privacy is the default

**NO UPLOADS. NO ACCOUNTS. NO TRACKING.**

**Your images never leave your device.** Pixora does not send image pixels to a Pixora server or a remote image-processing provider. Canvas exports are newly encoded files, so EXIF, GPS and application metadata are not carried into the output by default.

Base64 data is generated locally. It only leaves the device if you explicitly copy, download or share it somewhere else.

### Portable `.pixora` projects

Pixora can save the current workspace as a `.pixora` file. The format is a local ZIP container with a `manifest.json`, the original source images and the current editing settings. Opening the file restores the editable workspace and re-renders the result in the browser.

Saving and opening a project are explicit local file operations. Pixora does not upload project files, source images or editing settings to a server.

The optional AI background-removal mode downloads its self-hosted model and runtime assets on first use. That request contains model files, not the image being processed. The assets are stored by the browser cache for later local inference.

## Free Software

Pixora is Free Software released under the AGPL-3.0 license. You can inspect, modify and redistribute the project under the terms of that license.

The local AI background-removal package is licensed under AGPL-3.0. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) before distributing a build.

## Architecture

Pixora is a static Vite application built with React and TypeScript:

```text
File API -> image pipeline -> Canvas / Worker / WASM / WebGPU -> Blob -> download
```

The application uses relative asset paths and self-hosted model assets so it can be deployed to a GitHub Pages repository subpath without a backend or hard-coded root URLs.

## Local AI Background Removal

The AI mode uses `@imgly/background-removal` with `onnxruntime-web`. Inference runs in the browser and prefers WebGPU, with a Firefox-safe WASM/CPU fallback. The quantized model and runtime assets are loaded lazily on first use and total approximately 75 MB. Pixora never sends image data to the model provider.

## Development

```bash
npm install
npm run dev
```

Before opening a pull request, run:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run e2e
```

The browser tests use Playwright. Install Chromium once with `npx playwright install chromium` before running `npm run e2e` locally.

## Deployment

`.github/workflows/deploy.yml` installs dependencies, runs lint, typecheck, tests and a production build, then publishes `dist` through the GitHub Pages deployment environment on pushes to `main`.

The custom domain is declared in [`public/CNAME`](public/CNAME). Configure the repository's Pages settings to use `pixora.alihankarakus.com` and enable **Enforce HTTPS** after GitHub provisions its certificate.

Enable **Settings -> Pages -> GitHub Actions** in the repository. The generated site is available at:

```text
https://USERNAME.github.io/REPOSITORY/
```
