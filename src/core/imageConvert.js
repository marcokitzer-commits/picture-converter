'use strict';

const { Jimp, JimpMime } = require('jimp');

/**
 * Dekodiert beliebige unterstützte Bildbytes und liefert eine JPEG-Datei
 * (RGB, transparente Bereiche auf Weiß, Seitenverhältnis unverändert,
 * keine Hochskalierung, hohe Qualität).
 *
 * @param {Buffer} inputBuffer
 * @returns {Promise<Buffer>}
 */
async function convertToJpeg(inputBuffer) {
  let image;
  try {
    image = await Jimp.read(inputBuffer);
  } catch (err) {
    throw new Error(`Bilddatei ist ungültig oder beschädigt: ${err.message}`);
  }

  const background = new Jimp({ width: image.bitmap.width, height: image.bitmap.height, color: 0xffffffff });
  background.composite(image, 0, 0);

  return background.getBuffer(JimpMime.jpeg, { quality: 92 });
}

module.exports = { convertToJpeg };
