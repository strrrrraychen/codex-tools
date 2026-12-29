# Optional offline lab

This lab runs the installed Codex app-server against a loopback WebSocket stub. It generates
its own audio and simulates model replies. No login, real API key, media files, or hook
installation are needed.

Use Node.js 20+ and a compatible Codex executable on PATH (`codex.exe` on Windows,
`codex` on Unix). The client needs the experimental app-server hook API. Audio modes also
require an audio-capable profile in the client's local model catalog. From the repository root:

```sh
node lab/repro.cjs submit
node lab/repro.cjs tiny
```

`submit` blocks the first synthetic prompt and allows the next. Check for cumulative
request counts of 0 then 1 in `turns`. In `tiny`, check for one generating request with
`"audio":1` and `"clips":[0]`. If either check fails, diagnose client compatibility first.

| Additional mode | What it exercises |
| --- | --- |
| `guard-short` | One second of WAV, then text, using a temporary copy of the repository's `guard.cjs` |
| `small` | 20 one-minute WAVs, then one more |
| `control` | 23 one-minute WAVs, then one more, with observational hooks |
| `compact` | Same as control, with a synthetic request to stop automatic compaction |
| `guard` | Same as control, using `guard.cjs` and a final text follow-up |
| `control-tool`, `guard-tool` | A synthetic tool returns batches of 12, 11 and 1 one-minute MP3s as far as the client proceeds. Requires `ffmpeg` on PATH. |

Run one mode at a time. Large scenarios can use hundreds of megabytes of memory and
temporary storage. The JSON summary separates generating `requests` from `prewarm` events.
`clips` contains WAV marker indices (null for MP3), and `prev` indicates a previous response ID.
Hook `snapshots` count audio entries in the temporary transcript, which can include duplicates
after compaction. Inspect the events and requests for the actual result. A blocked turn can
report `completed`. Thresholds and behavior can vary by client version. This simulation
cannot establish production service limits or billing behavior.

Each run creates a unique temporary home and workspace. Only the generated hooks are trusted
in that home. The client receives a dummy key, a loopback endpoint, and a limited environment
with external proxies pointed at an unused local port. The harness removes its temporary
directory on normal completion and handled failures. Forced termination can leave a directory
named `codex-guard-synthetic-*` in the system temporary directory. Use trusted executables
and a network-isolated environment if you need OS-enforced offline operation.
