# LieneCut performance budget

The delivered localhost HTML is about 13.4 MiB including the compressed ML worker, model and runtime. The worker loads on demand. The empty static page must serve successfully, show its initial state, and report less than two seconds of JavaScript task duration. `tools/performance-check.mjs` checks startup.

There is no authenticated response, CDN, server cache, database, rate-limit service, or shared user data. The local server sends `Cache-Control: no-store`; this avoids stale local builds and any cross-user cache concern. Browser image limits bound decode work. Reassess this small local budget if hosting, large assets, or background processing is added.
