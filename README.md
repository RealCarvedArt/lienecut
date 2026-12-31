# LieneCut

A local sticker-layout and print-and-cut app for the Liene PixCut S1. The browser processes artwork on this computer. Printing sends the finished sheet to the chosen printer over USB or Bluetooth.

## Windows localhost release

1. Download [LieneCut-1.2.0-windows-localhost.zip](https://github.com/RealCarvedArt/lienecut/releases/download/v1.2.0/LieneCut-1.2.0-windows-localhost.zip).
2. Install Node.js 22.18 or newer, extract the ZIP, then double-click **LieneCut.exe**. It starts the server at **http://127.0.0.1:5219** and opens a dedicated Chrome or Edge app window without a terminal window. **Start Printer.cmd** is also included.

No npm install or build is needed for the release. Closing the last LieneCut app window shuts down its server and frees the port. Launching the same version again while it is open reuses its server. Save your project before closing or updating. The dedicated browser profile needs printer permission once. The server listens only on your computer; set LIENECUT_PORT to choose a different port.

## Make a sheet

Add JPEG, PNG, WebP or GIF artwork. Select an image to rotate, resize, set a 0–10 mm border color and position, fill a closed outline, or crop to it. **Remove background** runs U²-Net lite in a local worker. **Remove solid color** uses edge-connected color matching. The tolerance slider switches to that method. **Restore original** recovers the original pixels.

**Edit cutlines** starts from the visible outline. Drag nodes or enter millimeters. Click a segment to insert a node. Open a loop, split a path, or select a node on each of two paths to join them. Add an ellipse for a hole. Applying changes fixes the cutlines to that image as it moves and scales. Border changes then affect print only. Reset the paths to resume automatic tracing. **Draw template** creates standalone geometry, including open strokes and multiple closed paths.

**Save project** writes a version 2 `.lienecut` file. Version 1 files still open. Save a separate copy for older installations. Projects include original pixels retained for restoration. Legacy fixed PLT paths keep their original pressure and coordinates.

## Print and calibrate

Close other printer apps. Choose USB, Bluetooth Classic or Bluetooth LE in Chrome or Edge, then **Connect printer**. For Bluetooth Classic, pair in Windows first, then select the paired serial port. You may need to reselect the port after reopening.

Select a printer, material and cut type before editing pressure. The browser saves each combination locally. Liene starts at 42 for kiss cuts and 53 for contour perforation. Oracal 651 white, clear and custom stocks start at 35 and 45 as trial values. Test one sheet first. Perforations use cuts up to 8 mm with 0.05 mm bridges and can wear the cutting strip. See the [PixCut protocol notes](https://github.com/arthaxllc/PixCut-App) and [pressure guidance](https://stixcut.com/support/).

**Calibrate cut** prints a kiss-cut test sheet. Read A–D with the title upright and enter signed millimeter readings. LieneCut averages each axis and saves the opposite shift locally for this printer. It rejects cuts that would move outside the sheet. For firmware calibration use [Liene's procedure](https://www.liene-life.com/blogs/how-tos/how-to-calibrate-cutting-with-pixcut-s1), then reset the local shift to avoid double correction.

Use **Add printer** for additional devices. **Bulk print saved designs** checks files before printing, then groups them by material and prompts before each batch. All listed printers share the work. Each file can request 1–999 sheets. A printer's saved pressure takes priority over the project's value. Verify the pressures shown before confirming. An interrupted job can still be present in the printer. Check completed sheets before resuming. The queue is held in memory and discarded when the window closes.

## Limits

Images are limited to 20 MiB and 16 megapixels each, with 100 files or 100 MB per import. Projects allow 100 MB, 500 items and 64 megapixels including original backgrounds. Each sticker can store 1,000 paths and 20,000 nodes, with 100,000 nodes per project. Prepared queue files are limited to 128 MiB in total.

WebUSB cannot forcibly interrupt an already-running USB transfer; cancellation stops subsequent chunks and requests printer cancellation.

## Development

```sh
npm ci
npm test
npm run build
npm start
# Or rebuild on each request:
npm run dev
```

## Credits and license

The local build includes [U²-Net lite](https://github.com/xuebinqin/U-2-Net) and [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) with embedded licenses. Bluetooth LE protocol reference from [eastbaymakersclub/pixcut-s1](https://github.com/eastbaymakersclub/pixcut-s1).

Based on [BrenCut by LTKMN](https://github.com/LTKMN/brencut). Cut-path tracer: [honeymaro/pixcut](https://github.com/honeymaro/pixcut), vendored with its MIT license. USB protocol research: [popcornhax/PixCut-App](https://github.com/popcornhax/PixCut-App), MIT.

MIT; see [LICENSE](LICENSE). Not affiliated with Liene or Hannto.
