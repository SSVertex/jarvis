# Rust migration ledger

This ledger describes the checked-in state, not the intended end state. The
existing Node/React launch path remains authoritative until the parity gates
below pass. Do not remove it just because the Rust crate builds.

## Current API surface (2026-12-05)

The Node tree has 103 declared HTTP handler methods across its mounted routers.
The Rust router has 31 route patterns (35 method bindings). These are surface
counts, not a feature-parity score.

| Capability | Node/TypeScript | Rust | Status |
|---|---|---|---|
| State, settings, SSE events | `/api/state`, `/api/settings`, `/api/events` | Same routes | Partial parity; compare validation, payloads, presence, and broadcasts |
| Voice catalog, preview, TTS | `/api/voices`, `/api/voices/preview`, `/api/tts` | Same routes | Partial; provider/catalog edge cases need parity tests |
| Chat/model | `/api/chat` | `/api/chat` | Partial: five-round OpenAI-compatible/Anthropic tool loop covers news, weather, TCMB markets, Wikipedia, simulated home controls, memory add/remove, and book add/note/status. Library context and spoiler-aware book-chat notes are ported. Remaining Node tools, image/photo resolution, brief flow, scripted replies, and full prompt behavior are missing |
| Memory | `/api/memory`, `/api/memory/:id`, profile | Memory routes | Partial; profile read/write and persisted memory tool actions exist, but full behavior parity remains |
| Library records | `/api/kitaplik` CRUD, notes, manual add, suggestions, covers | Same core routes plus reading-profile, add-suggestion, and cover routes | Partial: persistent library JSON, six normalized sections, book add/edit/delete, note/history, reading profile, add-suggestion, and uploaded/Open Library cover cache are ported. Shelf/photo scans, section-photo management, Jarvis book pages, and mood/taste recommendation generation remain missing |
| Dashboard / smart home | `/api/dashboard`, `/api/home`, `/api/home/:id` | Same routes | Dashboard fetches Open-Meteo, TCMB rates with six prior business days, and 57 RSS feeds / 25 outlets; RouteLLM health ping is now implemented. Dashboard background broadcasts and Home Assistant remain incomplete. Four simulated devices persist and coffee timers resume |
| Speech recognition | `/api/stt` | `/api/stt` | Partial: Groq/OpenAI transcription and Gemini/Abacus audio-chat paths are ported, with Turkish context cleanup; real provider/device verification remains |
| Video / image / metrics | `/api/video-blocked`, `/api/genimg/:file`, `/api/img`, `/api/metrics` | Same routes | Partial: safe generated-PNG serving, RSS-image allow-list proxy, timing logs, and blocked-video ID persistence exist. Image generation and YouTube embed/search remain missing |
| Time, health, clear, attention, wake/sleep | Matching routes | Matching routes | Health ping and cached RSS source status are implemented; validate payloads, wake timing, and event behavior against Node |
| Other server routers | Camera, library extensions, news center, guard, observatory, and brain setup | Not yet ported | Basic library records API is ported; remaining areas are substantial feature families |
| Web application | React/Vite (`web/src`) | No Rust/WASM UI | Missing; React remains required to run the current application |

The web tree is about 1.98 MB of source and the Node server tree about 0.89 MB.
Replacing the frontend is a separate large migration, not a small server cleanup.

## Required order of work

1. **Provider tools:** ten tools and OpenAI/Anthropic adapters are
   implemented. A local mock-provider test covers the two-turn exchange, and
   state tests cover persisted home/memory/book actions. Add mood/taste
   recommendation and book-page tools, then news-center,
   camera, YouTube, guard, and observatory tools. Never advertise
   unimplemented schemas to live models.
2. **API parity:** finish dashboard broadcasts, Home Assistant, settings
   behavior, image generation, YouTube search/embed, camera APIs, and the
   remaining library scan/section/page/recommendation endpoints. STT, metrics,
   static-image, RSS-image-proxy, and core library CRUD routes exist but still
   need broader endpoint contract tests. Preserve request/response contracts
   and SSE ordering.
3. **Frontend replacement:** port the UI and interactive modules to Rust/WASM
   while keeping current visual and mobile behavior. Keep React available for
   comparison until screenshot and interaction checks pass on desktop and
   phone-sized viewports.
4. **Cutover:** make Rust the only production runtime only after feature tests,
   build, and manual mobile verification pass; retain a documented rollback
   path until then.

## Verification gates

- Rust: `cargo fmt --all -- --check`, `cargo test --locked --workspace`, and
  `cargo build --locked --workspace`.
- Existing frontend: `npm run build`.
- Contract parity: compare each Node and Rust endpoint using the same fixtures,
  including errors, authentication, persistence, and SSE.
- Mobile: inspect at narrow (320-390 CSS px) and tablet widths; test zoom,
  keyboard, microphone, and camera on a real HTTPS origin.

The current `npm run dev` / `npm start` path still launches the Node API on port
8787 and React/Vite. The Rust API is a separate service on port 8788 (the
launcher currently uses it for local TTS/state only). This is not a Rust-only
deployment yet.

In this Windows workspace Cargo is installed at
`C:\Users\Vertex\.cargo\bin\cargo.exe`, but is not on `PATH`. Use a separate
target directory while a server process holds the default `jarvis-server.exe`
open.
