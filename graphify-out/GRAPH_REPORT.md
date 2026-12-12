# Graph Report - Iamage-Toolkit  (2026-12-12)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 808 nodes · 1737 edges · 47 communities (36 shown, 11 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.92)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `00944ff9`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- removal_engine.py
- main.py
- App.tsx
- App
- environment
- image-processing.ts
- deploy.yml
- WorkspaceProps
- storage.py
- common.py
- package.json
- JobOptions
- upscale.py
- prepare-upscale-model.py
- test_upscale_tiles.py
- api.ts
- compilerOptions
- server-tools.ts
- worker-cpu
- environment
- compilerOptions
- tasks.py
- ml-background-removal.ts
- services
- environment
- backend
- healthcheck
- i18n.tsx
- environment
- image-analysis.ts
- schemas.py
- dependencies
- project.ts
- scripts
- files.ts
- Settings
- @playwright/test
- vite
- UploadProps
- CropOverlay
- tsconfig.json
- seed-models.sh
- worker-cpu.sh
- worker-gpu.sh
- sw.js

## God Nodes (most connected - your core abstractions)
1. `App()` - 55 edges
2. `Workspace()` - 43 edges
3. `useI18n()` - 36 edges
4. `get_settings()` - 35 edges
5. `environment` - 35 edges
6. `WorkspaceProps` - 30 edges
7. `JobOptions` - 30 edges
8. `environment` - 28 edges
9. `process_upscale()` - 23 edges
10. `Icon()` - 22 edges

## Surprising Connections (you probably didn't know these)
- `create_job()` --uses--> `JobOptions`  [INFERRED]
  backend/app/main.py → backend/app/schemas.py
- `process_background_removal()` --uses--> `JobOptions`  [INFERRED]
  backend/app/processors/background.py → backend/app/schemas.py
- `process_upscale()` --uses--> `JobOptions`  [INFERRED]
  backend/app/processors/upscale.py → backend/app/schemas.py
- `process_job()` --uses--> `JobOptions`  [INFERRED]
  backend/app/tasks.py → backend/app/schemas.py
- `test_options_defaults_are_safe()` --calls--> `JobOptions`  [EXTRACTED]
  backend/tests/test_schemas.py → backend/app/schemas.py

## Import Cycles
- None detected.

## Communities (47 total, 11 thin omitted)

### Community 0 - "removal_engine.py"
Cohesion: 0.07
Nodes (42): _env_bool(), _env_float(), _env_int(), get_settings(), _birefnet_ready(), _component_cleanup(), decontaminate(), _detail_mask() (+34 more)

### Community 1 - "main.py"
Cohesion: 0.06
Nodes (28): cancel_job(), _clean_status(), _cleanup_loop(), create_job(), delete_job_artifacts(), download_result(), _fetch_job(), get_job() (+20 more)

### Community 2 - "App.tsx"
Cohesion: 0.10
Nodes (56): AdjustmentSlider(), AdjustSettings(), AnalysisSettings(), BackgroundSettings(), Base64ImportSettings(), Base64Settings(), BatchItem, BatchQueue() (+48 more)

### Community 3 - "App"
Cohesion: 0.09
Nodes (32): App(), applyCropAspect(), cancelCurrentServerJob(), commitSettings(), exportBatch(), exportFavicon(), exportIco(), exportImage() (+24 more)

### Community 4 - "environment"
Cohesion: 0.12
Nodes (37): environment, CLEANUP_INTERVAL_SECONDS, CORS_ORIGINS, CPU_JOB_TIMEOUT_SECONDS, DATA_DIR, GPU_JOB_TIMEOUT_SECONDS, JOB_TTL_SECONDS, MAX_IMAGE_PIXELS (+29 more)

### Community 5 - "image-processing.ts"
Cohesion: 0.08
Nodes (27): Adjustments, applyAdvancedAdjustments(), applyBackgroundRemoval(), distanceAt(), enqueue(), applyPixelate(), applySharpen(), applyTemperature() (+19 more)

### Community 6 - "deploy.yml"
Cohesion: 0.07
Nodes (31): runs-on, steps, concurrency, cancel-in-progress, group, environment, needs, runs-on (+23 more)

### Community 8 - "storage.py"
Cohesion: 0.14
Nodes (10): ImageValidationError, open_image_rgb(), safe_stem(), validate_image(), test_cleanup_expired_keeps_recent_uploads_and_removes_old_results(), test_safe_stem_removes_path_and_unsafe_characters(), test_validate_image_rejects_excessive_pixels(), test_validate_image_rejects_long_side() (+2 more)

### Community 9 - "common.py"
Cohesion: 0.15
Nodes (9): encode_preview_png(), _image_is_blank(), load_array(), merge_alpha(), save_array(), _save_with_avifenc(), test_background_removal_rejects_opaque_formats_before_model_load(), test_blank_output_detection_uses_alpha() (+1 more)

### Community 10 - "package.json"
Cohesion: 0.12
Nodes (23): devDependencies, eslint@^9.33.0, @eslint/js@^9.33.0, eslint-plugin-react-hooks@^6.1.1, eslint-plugin-react-refresh@^0.4.20, globals@^16.3.0, @types/react@^19.1.10, @types/react-dom@^19.1.7 (+15 more)

### Community 11 - "JobOptions"
Cohesion: 0.21
Nodes (14): process_cpu(), _resize_target(), JobOptions, _gradient(), _run(), test_equalize_changes_contrast_of_flat_image(), test_grayscale_has_equal_channels(), test_jpeg_flattens_alpha_to_white() (+6 more)

### Community 12 - "upscale.py"
Cohesion: 0.18
Nodes (13): BlankOutputError, JobCanceled, ProcessingError, available_models(), gpu_available(), _gpu_index(), _lavapipe_icd(), _model_scale() (+5 more)

### Community 13 - "prepare-upscale-model.py"
Cohesion: 0.17
Nodes (6): _download(), _fix_param(), main(), main(), _rename_input(), _sha256()

### Community 14 - "test_upscale_tiles.py"
Cohesion: 0.15
Nodes (13): _apply_sharpen(), _resolve_model(), _tile_candidates(), _clear_settings_cache(), test_auto_model_falls_back_when_the_2x_checkpoint_is_missing(), test_auto_model_uses_the_native_2x_checkpoint(), test_auto_tile_starts_at_the_safe_default(), test_large_requested_tile_is_clamped_and_retried_smaller() (+5 more)

### Community 15 - "api.ts"
Cohesion: 0.17
Nodes (16): abortableDelay(), API_BASE, assertDecodableImage(), createServerJob(), downloadJobResult(), fetchHealth(), fetchJob(), Health (+8 more)

### Community 16 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, allowSyntheticDefaultImports, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, lib (+10 more)

### Community 17 - "server-tools.ts"
Cohesion: 0.17
Nodes (15): AI_UPSCALE_TOOL, BACKGROUND_REMOVAL_TOOL, browserBaseSettings(), buildServerOptions(), defaultServerOptions, isGpuTool(), requiresManualTrigger(), SERVER_CPU_TOOLS (+7 more)

### Community 18 - "worker-cpu"
Cohesion: 0.13
Nodes (16): depends_on, redis, disable, condition, worker-cpu, worker-gpu, command, depends_on (+8 more)

### Community 19 - "environment"
Cohesion: 0.15
Nodes (13): environment, resources, NVIDIA_DRIVER_CAPABILITIES, NVIDIA_VISIBLE_DEVICES, UPSCALER_CPU_FALLBACK, UPSCALER_DEVICE, devices, reservations (+5 more)

### Community 20 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, allowImportingTsExtensions, lib, module, moduleDetection, moduleResolution, noEmit, skipLibCheck (+5 more)

### Community 21 - "tasks.py"
Cohesion: 0.26
Nodes (6): process_background_removal(), output_extension(), cleanup_expired(), process_job(), progress(), _report()

### Community 22 - "ml-background-removal.ts"
Cohesion: 0.22
Nodes (10): vitest@^3.2.4, vitest, getModelPublicPath(), loadEngine(), ML_MODEL_SIZE_LABEL, MlDevice, ProgressHandler, RemoveBackgroundEngine (+2 more)

### Community 23 - "services"
Cohesion: 0.17
Nodes (11): condition, backend, depends_on, ports, restart, name, services, frontend (+3 more)

### Community 24 - "environment"
Cohesion: 0.21
Nodes (11): devices, environment, REALESRGAN_MAX_TILE, REMOVAL_DEVICE, UPSCALER_CPU_FALLBACK, UPSCALER_DEVICE, services, backend (+3 more)

### Community 25 - "backend"
Cohesion: 0.24
Nodes (11): REMOVAL_MODEL, VITE_API_BASE_URL, build, restart, volumes, args, context, build (+3 more)

### Community 26 - "healthcheck"
Cohesion: 0.24
Nodes (11): healthcheck, interval, retries, start_period, test, timeout, command, healthcheck (+3 more)

### Community 27 - "i18n.tsx"
Cohesion: 0.22
Nodes (7): react@^19.1.1, react, Dictionary, english, I18nContext, I18nValue, LanguageProvider()

### Community 28 - "environment"
Cohesion: 0.24
Nodes (9): environment, REMOVAL_DEVICE, UPSCALER_CPU_FALLBACK, UPSCALER_DEVICE, services, backend, worker-gpu, deploy (+1 more)

### Community 29 - "image-analysis.ts"
Cohesion: 0.33
Nodes (8): sampleColor(), analyzeImage(), analyzePixels(), ColorSwatch, ImageAnalysis, rgbToHex(), sampleImageColor(), toHex()

### Community 30 - "schemas.py"
Cohesion: 0.25
Nodes (3): test_options_defaults_are_safe(), test_options_reject_out_of_range_values(), test_options_reject_unknown_fields()

### Community 31 - "dependencies"
Cohesion: 0.22
Nodes (9): dependencies, @imgly/background-removal@^1.7.0, jszip@^3.10.1, onnxruntime-web@^1.21.0, react-dom@^19.1.1, @imgly/background-removal, jszip, onnxruntime-web (+1 more)

### Community 32 - "project.ts"
Cohesion: 0.31
Nodes (8): isImageSettings(), isManifest(), isRecord(), KISARA_PROJECT_FORMAT, KISARA_PROJECT_VERSION, KisaraProject, ProjectImage, ProjectManifest

### Community 33 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, dev, e2e, lint, preview, test, typecheck

### Community 34 - "files.ts"
Cohesion: 0.43
Nodes (5): ACCEPTED_TYPES, extensionForType(), formatBytes(), isSupportedImage(), MAX_FILE_SIZE

### Community 36 - "@playwright/test"
Cohesion: 0.40
Nodes (3): onePixelPng, @playwright/test@^1.62.1, @playwright/test

### Community 37 - "vite"
Cohesion: 0.40
Nodes (4): vite@^7.1.2, @vitejs/plugin-react@^5.0.2, vite, @vitejs/plugin-react

## Knowledge Gaps
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `WorkspaceProps` connect `WorkspaceProps` to `App.tsx`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `removal_engine.py` be split into smaller, more focused modules?**
  _Cohesion score 0.07283702213279677 - nodes in this community are weakly interconnected._
- **Why does `get_settings()` connect `removal_engine.py` to `main.py`, `Settings`, `common.py`, `upscale.py`, `test_upscale_tiles.py`, `tasks.py`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **Should `main.py` be split into smaller, more focused modules?**
  _Cohesion score 0.06497175141242938 - nodes in this community are weakly interconnected._
- **Why does `App()` connect `App` to `App.tsx`, `files.ts`, `image-processing.ts`, `api.ts`, `server-tools.ts`, `ml-background-removal.ts`, `i18n.tsx`, `image-analysis.ts`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.09526592635885447 - nodes in this community are weakly interconnected._
- **Should `App` be split into smaller, more focused modules?**
  _Cohesion score 0.0931174089068826 - nodes in this community are weakly interconnected._