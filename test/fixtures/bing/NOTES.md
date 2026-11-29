# Bing Maps point compression fixtures

## microsoft.json

Every example in Microsoft's documentation of the format, from MicrosoftDocs/bingmaps-docs (text CC BY 4.0, code samples MIT), checked on 2026-11-29:

- `elevations`: "Point Compression Algorithm" (`rest-services/elevations/point-compression-algorithm.md`), the four points of the worked example and every intermediate table, steps 2 to 9, down to `vx1vilihnM6hR7mEl2Q`. Its "JSON TEST Response" gives the same string for a request with only the first three points; that's a mistake on the page, as three points encode to `vx1vilihnM6hR7mE`.
- `v8`: "Point Compression Example" of the Bing Maps V8 web control (`v8-web-control/map-control-concepts/point-compression-example.md`): a string that decodes to a section of the 520 highway in Bellevue and has to encode back to itself.
- `geodata`: the `Shape` of the Atom example response on the "Geodata API" page (`spatial-data-services/geodata-api.md`): a PostCode1 ring around 47.64054, -122.12934, with its `BestMapViewBox`. The response says `NumPoints` 6210, but the ring in the example has 1642 points; the page shortened the example.

## The references

- Microsoft's JavaScript encoder from the Point Compression Algorithm page, and its C# decoder (`TryParseEncodedValue`) from the Geodata API page, both MIT. `test/bing.test.js` has them, the JavaScript one as published and the C# one in JavaScript with BigInt for `long`.
- `bing-point-encoder` 1.0.0 by Haoliang Yu (MIT), a dev dependency. It takes and returns `[lng, lat]`.
- `test/bing.test.js` also has its own BigInt version of the steps.

Where they differ from polytini, which follows the text of the steps:

- Microsoft's JavaScript sample and `bing-point-encoder` loop `while (index > 0)`, so they write nothing for a value of 0: a point equal to the one before it, or a first point at 0, 0. Step 7 says to write a zero, `A`. The cross-checks leave out repeated points for that reason.
- Microsoft's sample and `bing-point-encoder` round with `Math.round`, so -0.5 units become 0. polytini rounds half away from zero. The test checks the exact ties both ways.
- Step 3 adds or subtracts 360 degrees from a longitude step past 180. None of the code does, and no decoder undoes it.
- The C# decoder multiplies by 0.00001 and `bing-point-encoder` divides; the tests compare integers with the C# one.
