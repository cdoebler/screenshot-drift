const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('playwright-core/lib/utilsBundle');
const { imageDiff } = require('../lib/imagediff');

function png(width, height, pixels) {
  const img = new PNG({ width, height });
  pixels.forEach((rgba, i) => img.data.set(rgba, i * 4));
  return PNG.sync.write(img);
}
const pixel = (buf, i) => [...PNG.sync.read(buf).data.subarray(i * 4, i * 4 + 4)];

test('imageDiff marks changed pixels red and fades unchanged ones', () => {
  const black = [0, 0, 0, 255];
  const { png: out, changed } = imageDiff(png(2, 1, [black, black]), png(2, 1, [black, [0, 0, 1, 255]]));
  assert.equal(changed, 1);
  assert.deepEqual(pixel(out, 0), [230, 230, 230, 255]);
  assert.deepEqual(pixel(out, 1), [255, 0, 0, 255]);
});

test('imageDiff counts area outside the smaller image as changed', () => {
  const white = [255, 255, 255, 255];
  const { png: out, changed } = imageDiff(png(1, 1, [white]), png(1, 2, [white, white]));
  assert.equal(changed, 1);
  assert.equal(PNG.sync.read(out).height, 2);
  assert.deepEqual(pixel(out, 0), [255, 255, 255, 255]);
});
