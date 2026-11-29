# Esri compressed geometry fixtures

## sandiego.json

Three responses of Esri's public sample server, `https://sampleserver6.arcgisonline.com/arcgis/rest/services/NetworkAnalysis/SanDiego/NAServer/Route/solve` (ArcGIS Server 10.91), retrieved on 2026-11-29 without a key. The same route between two stops in San Diego, `-117.1957,32.7366;-117.1611,32.7157`, with `returnDirections=true&returnRoutes=true`:

- `outSR=4326`: WGS84 degrees, the classic form, factors around 18,320,000
- `outSR=102100`: Web Mercator meters, the classic form, factor 164
- `outSR=4326&outputLines=esriNAOutputLineTrueShapeWithMeasure`: the newer form with m-values (flags 2)

Each response has the 12 direction strings (`compressedGeometry`) and the route's full geometry (`routePath`), as the service returned them. The request URLs are in the file. Nothing else from the responses is kept.

The directions' vertices are up to 1.5 units of the factor away from the route's (8e-8 degrees, 9 mm): the service rounds its own coordinates, not the route's as printed. The m-values of a direction measure that direction, so they aren't the route's.

## The references

- Esri's C# decoder sample in the ArcGIS Server 10.1 SOAP API reference, `CompactStreetDirection` (`resources.arcgis.com/en/help/soap/10.1/01vp/01vp000001t1000000.htm`): the classic form, `+1lmo -> 55000`, the alphabet, and that anything but `0-9a-v` after a sign is an error. Statens vegvesen's routing service documents an extended copy of it that reads z-values.
- The decoder in the ArcGIS Maps SDK for JavaScript 4.30.9, `@arcgis/core/rest/support/DirectionsFeature.js`: the newer form, with flags 1 for z and 2 for m, the z part after the first `|` and the m part after the next. It's under the Esri Master License Agreement, so it isn't a dev dependency here and none of its code is in the repo. I ran it once outside the repo on the 36 strings and on 10,000 random ones from `/esri`'s encoder (classic, with z, with m and with both, at many factors): its output was the same as `/esri`'s decode for every one, number for number.
- `@esri/arcgis-rest-routing` 5.0.0 (Apache-2.0), `decompressGeometry`: the classic form only, with `parseInt(s, 32)`. A dev dependency; `test/esri.test.js` compares with it on the real strings and 3000 random ones.
- `test/esri.test.js` also has its own BigInt version of the format, written from the two decoders, for random lines with z, m and many factors.

The factor services pick, `floor((2^31 - 1) / max |value|)`, comes from these responses: every one of the 36 xy factors fits it, and the 12 m factors fit it within the rounding of the m-values.
