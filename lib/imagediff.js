// pngjs as bundled and exported by Playwright: no extra dependency. Its own comparator is internal API.
const { PNG } = require('playwright-core/lib/utilsBundle');

// Diff image in Playwright's style: unchanged pixels faded, changed ones red. Unlike toHaveScreenshot it has
// no tolerance, so it also shows changes that stayed below maxDiffPixelRatio. Returns { png, changed }.
function imageDiff(expectedBuf, actualBuf) {
  const a = PNG.sync.read(expectedBuf);
  const b = PNG.sync.read(actualBuf);
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const out = new PNG({ width, height });
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inBoth = x < a.width && y < a.height && x < b.width && y < b.height;
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      const same = inBoth && [0, 1, 2, 3].every((c) => a.data[ia + c] === b.data[ib + c]);
      if (same) {
        const gray = 0.299 * a.data[ia] + 0.587 * a.data[ia + 1] + 0.114 * a.data[ia + 2];
        out.data.fill(Math.round(255 - (255 - gray) * 0.1), o, o + 3);
      } else {
        changed++;
        out.data.set([255, 0, 0], o);
      }
      out.data[o + 3] = 255;
    }
  }
  return { png: PNG.sync.write(out), changed };
}

module.exports = { imageDiff };
