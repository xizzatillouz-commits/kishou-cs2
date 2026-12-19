# Kishou CS2

CS2 demo analysis and video editing studio with Steam OpenID, a coin ledger, configurable pricing and a Windows 3D POV pipeline.

## Windows

Install Node.js 24, FFmpeg (including ffprobe), Steam and CS2. Install Rust with Cargo for optional skin replacement. Run in PowerShell from the project directory.

    npm ci
    .\setup-render.ps1
    .\Kishou.cmd

Open http://127.0.0.1:4317. The local administrator key and existing data remain in %LOCALAPPDATA%\OrbitFrag for backwards compatibility. Keep this directory private. Run Steam and close CS2 before starting game capture. Only process trusted demos.

## Render

Deploy the Dockerfile as a single web service with health check /health. Use a random ADMIN_PASSWORD secret. Set SUPABASE_URL and SUPABASE_SECRET_KEY on the server only. Initialize a dedicated Supabase project with schema.sql. Use a fresh temporary STORE directory per container. The cloud entry point stores a compressed SQLite checkpoint in a restricted row with optimistic version checks. This is designed for one small instance, not horizontal scaling. Render supplies PORT and RENDER_EXTERNAL_URL. The cloud service supports Steam login, demo analysis and uploaded video editing. The Linux container cannot run CS2, Steam Desktop, skin replacement or native match imports. Uploaded media and the default SQLite workspace are temporary on ephemeral hosts. Keep live payments disabled on temporary storage.

## Tests

Run npm test. For UI pricing tests use an installed Google Chrome browser and run node price-test.js. Never commit production credentials, videos or replays.

The Rust workspace includes third-party code. See skin/LICENSE-BeanDx and skin/source2-demo for attribution.
