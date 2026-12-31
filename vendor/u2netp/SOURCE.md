# U²-Net lite for offline subject detection

The unmodified [U²-Net lite model by Qin et al.](https://github.com/xuebinqin/U-2-Net)
uses the Apache 2.0 license. The [ONNX export from rembg](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx)
matches [the rembg session checksum](https://github.com/danielgatis/rembg/blob/main/rembg/sessions/u2netp.py).

SHA-256 `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`

The build bundles [ONNX Runtime Web](https://github.com/microsoft/onnxruntime)
from the npm lockfile. Both licenses are included in the delivered HTML.
