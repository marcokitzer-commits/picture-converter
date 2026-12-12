'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Jimp } = require('jimp');
const { convertToJpeg } = require('../src/core/imageConvert');

test('JPEG-Export: transparente Bereiche werden auf Weiß gelegt, Seitenverhältnis bleibt erhalten', async () => {
  const src = new Jimp({ width: 20, height: 10, color: 0x00000000 }); // komplett transparent
  const pngBuffer = await src.getBuffer('image/png');

  const jpegBuffer = await convertToJpeg(pngBuffer);
  assert.equal(jpegBuffer.subarray(0, 2).toString('hex'), 'ffd8'); // gültiger JPEG-Header

  const decoded = await Jimp.read(jpegBuffer);
  assert.equal(decoded.bitmap.width, 20);
  assert.equal(decoded.bitmap.height, 10);

  const corner = decoded.getPixelColor(0, 0);
  // 0xRRGGBBAA – weißer, opaker Pixel erwartet
  assert.equal(corner, 0xffffffff);
});

test('JPEG-Export: ungültige Bilddaten werfen einen verständlichen Fehler', async () => {
  await assert.rejects(() => convertToJpeg(Buffer.from('not an image')), /ungültig oder beschädigt/);
});
