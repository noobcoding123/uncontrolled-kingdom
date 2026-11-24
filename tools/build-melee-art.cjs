const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'art/source/melee/attack-source.png');
// Source rows were inspected after generation. Each contains eight planted-foot poses.
const rowBounds = [0, 135, 255, 375, 495, 615, 725, 829, 932, 1030, 1122];
const directions = [[0, false], [2, true], [1, false], [2, false],
  [3, true], [3, false], [4, true], [4, false]];
const blank = (width, height) => sharp({ create: {
  width, height, channels: 4, background: '#00000000',
} });

async function buildCharacter(kind, sourceRow) {
  const idle = path.join(root, `art/v3/characters/${kind}/idle.png`);
  const { data: reference } = await sharp(idle).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const palette = new Map();
  for (let i = 0; i < reference.length; i += 4) {
    if (reference[i + 3] > 127) palette.set(reference.readUInt32BE(i), [...reference.subarray(i, i + 3)]);
  }
  const colors = [...palette.values()], colorCache = new Map();
  const meta = await sharp(source).metadata();
  const rows = [];
  for (let row = 0; row < 5; row++) {
    const top = rowBounds[sourceRow + row], height = rowBounds[sourceRow + row + 1] - top;
    const poses = [];
    for (let column = 0; column < 8; column++) {
      const left = Math.round(column * meta.width / 8);
      const width = Math.round((column + 1) * meta.width / 8) - left;
      const pose = await sharp(source).extract({ left, top, width, height }).ensureAlpha()
        .raw().toBuffer();
      let bottom = 0, first = height;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (pose[(y * width + x) * 4 + 3] > 127) { first = Math.min(first, y); bottom = Math.max(bottom, y); }
      }
      poses.push({ data: pose, width, height, first, bottom });
    }
    // Use one scale per direction, including the raised weapon in the windup.
    // The neutral pose determines body height, so attacking keeps the idle proportions.
    const neutral = poses[0], bodyHeight = kind === 'zombie' ? 44 : 46;
    const scale = bodyHeight / (neutral.bottom - neutral.first + 1);
    rows[row] = [];
    for (const pose of poses) {
      const width = Math.round(pose.width * scale), height = Math.round(pose.height * scale);
      const { data } = await sharp(pose.data, { raw: {
        width: pose.width, height: pose.height, channels: 4,
      } }).resize(width, height, { kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
      const frame = Buffer.alloc(64 * 64 * 4);
      const offsetX = Math.round(32 - width / 2), offsetY = 61 - Math.round(pose.bottom * scale);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4, px = x + offsetX, py = y + offsetY;
        if (data[i + 3] < 128 || px < 1 || px > 62 || py < 1 || py > 62) continue;
        const key = data.readUInt32BE(i) >>> 8;
        let color = colorCache.get(key);
        if (!color) {
          let best = Infinity;
          for (const candidate of colors) {
            const distance = 2 * (candidate[0] - data[i]) ** 2 + 3 * (candidate[1] - data[i + 1]) ** 2 + (candidate[2] - data[i + 2]) ** 2;
            if (distance < best) { best = distance; color = candidate; }
          }
          colorCache.set(key, color);
        }
        const target = (py * 64 + px) * 4;
        frame[target] = color[0]; frame[target + 1] = color[1]; frame[target + 2] = color[2]; frame[target + 3] = 255;
      }
      rows[row].push(await sharp(frame, { raw: { width: 64, height: 64, channels: 4 } }).png().toBuffer());
    }
  }
  const layers = [];
  for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
    const [sourceDirection, mirror] = directions[row];
    let input = rows[sourceDirection][column];
    if (mirror) input = await sharp(input).flop().png().toBuffer();
    layers.push({ input, left: column * 64, top: row * 64 });
  }
  const output = path.join(root, `art/v3/characters/${kind}/attack.png`);
  await blank(512, 512).composite(layers).png().toFile(output);
  const game = path.join(root, `game/assets/resources/characters/${kind}/attack.png`);
  fs.copyFileSync(output, game);
  if (!fs.existsSync(game + '.meta')) {
    const metadata = JSON.parse(fs.readFileSync(game.replace('attack.png', 'run.png') + '.meta', 'utf8'));
    const uuid = crypto.randomUUID();
    const json = JSON.stringify(metadata).replaceAll(metadata.uuid, uuid).replaceAll('"run"', '"attack"');
    fs.writeFileSync(game + '.meta', JSON.stringify(JSON.parse(json), null, 2) + '\n');
  }
  return { input: await sharp(output).resize(1024, 1024, { kernel: 'nearest' }).png().toBuffer(), left: sourceRow ? 1024 : 0, top: 0 };
}

async function main() {
  const zombie = await buildCharacter('zombie', 0);
  const skeleton = await buildCharacter('skeleton', 5);
  await sharp({ create: { width: 2048, height: 1024, channels: 4, background: '#27362e' } })
    .composite([zombie, skeleton]).png().toFile(path.join(root, 'art/v3/melee-attacks-preview.png'));
  const manifest = {
    frameSize: 64, columns: 8,
    directions: ['up', 'left', 'down', 'right', 'up-left', 'up-right', 'down-left', 'down-right'],
    contactFrame: 4,
    source: 'art/source/melee/attack-source.png',
    sha256: crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex'),
    method: 'Built-in imagegen with existing zombie/skeleton identity references, transparent alpha, nearest-neighbour slicing, palette matching, foot alignment and west-facing mirroring.',
    actions: { zombie: 'Two-handed unarmed clawing grab', skeleton: 'One-handed short-sword slash' },
    attribution: 'LPC-derived zombie extension and existing AI-assisted skeleton extension. Original LPC attribution is retained in game/LICENSES/lpc.',
  };
  fs.writeFileSync(path.join(root, 'art/source/melee/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.mkdirSync(path.join(root, 'game/LICENSES/melee'), { recursive: true });
  fs.copyFileSync(path.join(root, 'art/source/melee/manifest.json'), path.join(root, 'game/LICENSES/melee/manifest.json'));
  console.log('Built zombie and skeleton melee attacks: 128 poses, 64px, eight directions.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
