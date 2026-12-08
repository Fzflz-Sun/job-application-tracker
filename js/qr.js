/**
 * Minimal, zero-dependency ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level L, Versions 1..20).
 * Generates crisp inline SVG for offline multi-device sync QR codes.
 */

// ISO/IEC 18004 Table 9 for Error Correction Level L (index = version 1..20)
const ECC_CODEWORDS_PER_BLOCK_L = [
  0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18,
  20, 24, 26, 30, 22, 24, 28, 30, 28, 28,
];

const NUM_ECC_BLOCKS_L = [
  0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4,
  4, 4, 4, 4, 6, 6, 6, 6, 7, 8,
];

// ECC Level L format bits = 01 (binary) -> 1
const ECC_FORMAT_BITS_L = 1;

function getNumRawDataModules(ver) {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

function getNumDataCodewordsL(ver) {
  return (
    Math.floor(getNumRawDataModules(ver) / 8) -
    ECC_CODEWORDS_PER_BLOCK_L[ver] * NUM_ECC_BLOCKS_L[ver]
  );
}

function getAlignmentPatternPositions(ver) {
  if (ver === 1) return [];
  const numAlign = Math.floor(ver / 7) + 2;
  const step = Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < numAlign; pos -= step) {
    result.splice(1, 0, pos);
  }
  return result;
}

function gfMultiply(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function reedSolomonComputeDivisor(degree) {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function reedSolomonComputeRemainder(data, divisor) {
  const result = new Uint8Array(divisor.length);
  for (const b of data) {
    const factor = b ^ result[0];
    for (let i = 0; i < result.length - 1; i++) {
      result[i] = result[i + 1];
    }
    result[result.length - 1] = 0;
    for (let i = 0; i < divisor.length; i++) {
      result[i] ^= gfMultiply(divisor[i], factor);
    }
  }
  return result;
}

function appendBits(val, len, bitBuf) {
  for (let i = len - 1; i >= 0; i--) {
    bitBuf.push((val >>> i) & 1);
  }
}

function buildDataCodewords(bytes, ver) {
  const dataCapacityBits = getNumDataCodewordsL(ver) * 8;
  const ccBits = ver <= 9 ? 8 : 16;
  const bb = [];

  // Mode indicator: Byte mode = 0100
  appendBits(0b0100, 4, bb);
  // Character count
  appendBits(bytes.length, ccBits, bb);
  // Payload bytes
  for (const b of bytes) {
    appendBits(b, 8, bb);
  }

  // Terminator (up to 4 zero bits)
  appendBits(0, Math.min(4, dataCapacityBits - bb.length), bb);
  // Pad to byte boundary
  appendBits(0, (8 - (bb.length % 8)) % 8, bb);

  // Alternate padding bytes 0xEC, 0x11
  for (let padByte = 0xec; bb.length < dataCapacityBits; padByte ^= 0xec ^ 0x11) {
    appendBits(padByte, 8, bb);
  }

  const codewords = new Uint8Array(bb.length / 8);
  for (let i = 0; i < bb.length; i++) {
    codewords[i >>> 3] |= bb[i] << (7 - (i & 7));
  }
  return codewords;
}

function addEccAndInterleave(data, ver) {
  const numBlocks = NUM_ECC_BLOCKS_L[ver];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK_L[ver];
  const rawCodewords = Math.floor(getNumRawDataModules(ver) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  const blocks = [];
  const rsDiv = reedSolomonComputeDivisor(blockEccLen);
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
    const dat = data.slice(k, k + datLen);
    k += datLen;
    const ecc = reedSolomonComputeRemainder(dat, rsDiv);
    const fullBlock = new Uint8Array(dat.length + ecc.length);
    fullBlock.set(dat, 0);
    fullBlock.set(ecc, dat.length);
    blocks.push({ dat, ecc, fullBlock });
  }

  const result = [];
  const maxDataLen = shortBlockLen - blockEccLen + (numShortBlocks < numBlocks ? 1 : 0);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) {
      if (i < blk.dat.length) result.push(blk.dat[i]);
    }
  }
  for (let i = 0; i < blockEccLen; i++) {
    for (const blk of blocks) {
      result.push(blk.ecc[i]);
    }
  }
  return new Uint8Array(result);
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function drawFunctionPatterns(modules, isFunction, ver) {
  const size = modules.length;
  const setFunc = (x, y, isDark) => {
    modules[y][x] = isDark ? 1 : 0;
    isFunction[y][x] = 1;
  };

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // 3 Finder patterns + separators
  const drawFinder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const xx = cx + dx;
        const yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(xx, yy, dist !== 2 && dist !== 4);
        }
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Alignment patterns
  const alignPos = getAlignmentPatternPositions(ver);
  const numAlign = alignPos.length;
  for (let i = 0; i < numAlign; i++) {
    for (let j = 0; j < numAlign; j++) {
      if (
        !(
          (i === 0 && j === 0) ||
          (i === 0 && j === numAlign - 1) ||
          (i === numAlign - 1 && j === 0)
        )
      ) {
        const cx = alignPos[i];
        const cy = alignPos[j];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            setFunc(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      }
    }
  }

  // Reserve format info modules (dummy mask 0 first)
  drawFormatBits(modules, isFunction, 0);

  // Version info for v >= 7
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }
}

function drawFormatBits(modules, isFunction, mask) {
  const size = modules.length;
  const setFunc = (x, y, isDark) => {
    modules[y][x] = isDark ? 1 : 0;
    isFunction[y][x] = 1;
  };

  const data = (ECC_FORMAT_BITS_L << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i++) setFunc(8, i, ((bits >>> i) & 1) !== 0);
  setFunc(8, 7, ((bits >>> 6) & 1) !== 0);
  setFunc(8, 8, ((bits >>> 7) & 1) !== 0);
  setFunc(7, 8, ((bits >>> 8) & 1) !== 0);
  for (let i = 9; i < 15; i++) setFunc(14 - i, 8, ((bits >>> i) & 1) !== 0);

  for (let i = 0; i < 8; i++) setFunc(size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
  for (let i = 8; i < 15; i++) setFunc(8, size - 15 + i, ((bits >>> i) & 1) !== 0);
  setFunc(8, size - 8, true); // Dark module
}

function drawCodewords(modules, isFunction, data) {
  const size = modules.length;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y][x] && i < data.length * 8) {
          modules[y][x] = (data[i >>> 3] >>> (7 - (i & 7))) & 1;
          i++;
        }
      }
    }
  }
}

function applyMask(modules, isFunction, mask) {
  const size = modules.length;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (isFunction[y][x]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (x + y) % 2 === 0; break;
        case 1: invert = y % 2 === 0; break;
        case 2: invert = x % 3 === 0; break;
        case 3: invert = (x + y) % 3 === 0; break;
        case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        case 7: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
      }
      if (invert) modules[y][x] ^= 1;
    }
  }
}

function getPenaltyScore(modules) {
  const size = modules.length;
  let score = 0;

  // Rule 1: Adjacent modules in row/col in same color
  for (let y = 0; y < size; y++) {
    let runColor = modules[y][0];
    let runLen = 1;
    for (let x = 1; x < size; x++) {
      if (modules[y][x] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = modules[y][x];
        runLen = 1;
      }
    }
  }
  for (let x = 0; x < size; x++) {
    let runColor = modules[0][x];
    let runLen = 1;
    for (let y = 1; y < size; y++) {
      if (modules[y][x] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = modules[y][x];
        runLen = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks of same color
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: Dark/light balance
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++;
    }
  }
  const total = size * size;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  score += Math.max(0, k) * 10;

  return score;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(text);

  // Pick smallest version 1..20 that fits
  let ver = -1;
  for (let v = 1; v <= 20; v++) {
    const ccBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + ccBits + bytes.length * 8;
    if (neededBits <= getNumDataCodewordsL(v) * 8) {
      ver = v;
      break;
    }
  }
  if (ver === -1) {
    throw new Error("文本过长，超出二维码容量限制。");
  }

  const dataCw = buildDataCodewords(bytes, ver);
  const allCw = addEccAndInterleave(dataCw, ver);

  const size = ver * 4 + 17;
  const modules = createMatrix(size);
  const isFunction = createMatrix(size);

  drawFunctionPatterns(modules, isFunction, ver);
  drawCodewords(modules, isFunction, allCw);

  // Pick best mask 0..7
  let bestMask = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(modules, isFunction, mask);
    drawFormatBits(modules, isFunction, mask);
    const score = getPenaltyScore(modules);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
    }
    applyMask(modules, isFunction, mask); // undo
  }

  applyMask(modules, isFunction, bestMask);
  drawFormatBits(modules, isFunction, bestMask);

  return modules;
}

export function renderQrSvg(text, border = 3) {
  const matrix = encodeQrMatrix(text);
  const size = matrix.length;
  const viewSize = size + border * 2;
  const parts = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix[y][x]) {
        parts.push(`M${x + border},${y + border}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="${parts.join("")}" fill="#0f172a"/></svg>`;
}
