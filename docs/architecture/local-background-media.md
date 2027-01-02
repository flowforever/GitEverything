# Local background media

Only the genuine packaged main window may import, list, read or delete local background media. Import opens a focused, parented native file picker. No renderer path, network URL, shell command, executable SVG, or global asset filesystem scope enters this API. The source is opened through a held exact directory, rejects symlink/reparse/linked/special files, verifies the selected named file and actual handle identity before and after the bounded read, and refuses remote/unknown filesystems (local Windows drive, macOS MNT_LOCAL, enumerated local Linux types). These are user-level checks, not OS sandbox guarantees against hostile same-user modifications after a final verification.

App-controlled user data stores only bounded immutable UUID-named records under background-media-v1. The app's existing local profile must exist; no arbitrary storage path is accepted. The directory is user-private on Unix, with native local app-data scope on Windows. Records contain a fixed magic, bounded typed metadata and exact input bytes. A staged exclusive file is synced and read back by SHA-256 before an exact no-clobber commit; a fail-closed cross-process catalog lock enforces 12 records and 96 MiB total. Temporary stages auto-clean on normal cancellation/failure; crash remnants are not automatically deleted on behalf of the user. Read reopens the exact record, revalidates header, length, SHA-256, media dimensions/duration and named file identity, then returns bounded base64 for a local Blob URL. Delete removes exactly one validated UUID record, never a recursive or user-supplied path. Unknown/corrupt records fail closed; no destructive recovery or bulk reset is added here.

## Wire contract and formats

All commands use the native app's existing typed IPC; no filesystem asset protocol is enabled.

- background_media_import(): BackgroundMedia | null
- background_media_list(): BackgroundMedia[]
- background_media_read({id}): {id, mime, digest, base64}
- background_media_delete({id}): boolean (false means no matching managed record)

BackgroundMedia fields: id (non-nil canonical UUID), kind (image or video), mime, bytes, width, height, digest (lowercase SHA-256), optional durationMs for video. Serialization is camelCase. No original name, path, EXIF fields or credentials are exposed. Original selected encoded content remains only in the local app profile and temporary renderer Blob; embedded metadata is not extracted or sent elsewhere. The renderer should revoke Blob URLs at replacement/unmount/delete, mute videos, stop motion according to existing reduced-motion/background visibility policy, and use a safe default if a record is unavailable or the window is detached.

Photos: static PNG/JPEG/WebP only, 8 MiB maximum, per axis 8192 and area 40,000,000 px. No GIF, SVG, APNG or animated WebP. Video: MP4/M4V H.264 (bounded AVC configuration and profile, one video track, optional bounded AAC audio), finite WebM VP8 (one video track, optional bounded Opus/Vorbis audio); no VP9/AV1, MOV/HEVC, unknown-size WebM, fragmented or unsupported container. Up to 24 MiB, each axis 3840, area 8,294,400 px, declared duration 1–120,000 ms. Native validation checks known signatures, complete bounded container metadata, declared dimensions, duration and supported codec, not full bitstream/frame decoding or availability of a platform-specific WebView decoder. Actual playback must still fail safely if unsupported. The app does not run a converter, ffmpeg, installer or any subprocess to import media.

## Verification

Authored native tests exercise static image/unsupported SVG/GIF, bounded MP4/WebM metadata, actual generated silent H.264 MP4 and VP8 WebM headers (ffprobe independently confirmed 64x48 / 0.2 seconds), media commit/read/delete, digest tamper rejection, item quota, cancellation, and Unix final/parent symlink refusal. The current agent environment lacks Rust; native tests are authored but not compiled or executed. The generated test fixtures are tiny synthetic media with no music or user data. Native packaged main-window picker, permissions, decoding, reduced motion, persistence and removal must be tested in hosted three-platform CI using the actual product candidate. UI integration is separate; this stage does not change theme CSS, Settings or existing workspace paint.
