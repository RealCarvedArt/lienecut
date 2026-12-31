# LieneCut local architecture

The Windows launcher opens the local editor in a dedicated Chrome or Edge profile.

## Boundaries and decisions
Browser files -> image-input/project validation -> in-memory artwork -> cut/raster snapshot -> browser-granted USB, Bluetooth Classic or Bluetooth LE -> PixCut S1.
Local HTTP server -> single built HTML -> browser. Save project -> explicit local download.
The server binds 127.0.0.1, accepts only localhost/127.0.0.1 Host with matching Origin, GET/HEAD at /, and never receives artwork. Headers deny framing, external connections, sniffing and referrers. Hash-authorized bundled script executes; inline styles support the existing canvas UI.
The browser manages USB, Bluetooth and serial port access. The background removal worker uses bundled WebAssembly and local model bytes. The page blocks network connections.
Device input queues and ACKs are limited to 64 KiB, parser remainders are bounded, transport failures surface to the UI, assigned upload jobs are cancelled on failure. In-flight WebUSB transfers cannot be forcibly interrupted.
Images are bounded before decode. Project opening is transactional; malformed data preserves the current sheet. Printing snapshots raster and cuts before asynchronous encoding and locks editing.

## Contracts
This app has no service API requiring OpenAPI. Executable contracts are src/project.js, src/image-input.js, src/protocol.js and server.mjs with test/project.test.mjs, test/image-input.test.mjs, test/core.test.mjs, test/security.test.mjs and test/usb-safety.test.mjs.
HTTP GET / returns self-contained HTML; HEAD returns headers; invalid Host/Origin 403, nonread method 405, unknown path 404, unavailable build 500 with generic error.
New projects use version 2 with material, cut mode, printable styles and optional normalized sticker paths. The validator still accepts v1. It validates metadata, embedded PNG headers and optional legacy PLT before decoding. Only allowlisted settings enter the editor.
USB io.write(endpoint, Uint8Array), io.read(endpoint, maximumLength, timeoutMs); PixCut serializes control requests. No firmware, calibration or factory commands are allowed.
Calibration uses a normal test print. The local correction translates generated PLT points within sheet bounds. Bulk printing preflights designs, partitions them by material, then assigns one sheet at a time to each connected printer. A failed worker stops new reservations. Other in-flight sheets may still complete.

## Privacy and UI
Data inventory: ../privacy/data-inventory.md. Artwork stays in tab memory until explicit save/print. Clear erases the working composite and references; browser-managed settings/USB grants and downloaded files have separate deletion paths. No third-party runtime processor or analytics.
Existing index.html tokens and src/app.js interaction states are retained. Empty, importing, error, disconnected, permission-cancelled, printing and cancellation states are covered by tools/ui-check.mjs and tools/security-check.mjs. Keyboard focus and responsive design are verified at 320/390/1440 pixels. No separate component framework or prototype is needed for the existing app.
Decision: retain vanilla JS, one bundled HTML, local Node server and existing WebUSB protocol; introducing a backend would add storage and attack surface without serving scope.

