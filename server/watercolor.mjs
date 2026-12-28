// 水彩画のローカル取り込み（ZIP展開・単体画像保存）と一覧取得。
// 外部依存を持たず Node 標準機能だけで動く。保存先は media/watercolor/（GitHub には上がらない）。
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describeWatercolorItem } from '../shared/watercolor.mjs';

export const WATERCOLOR_SUBDIR = 'watercolor';
export const MAX_IMPORT_BYTES = 60 * 1024 * 1024;
export const MAX_ZIP_FILES = 80;
export const MAX_ZIP_ENTRIES = 500;
export const MAX_SINGLE_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_TOTAL_EXTRACT_BYTES = 120 * 1024 * 1024;

const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function extMatches(nameExt, detectedExt) {
  const e = String(nameExt || '').toLowerCase();
  if (e === detectedExt) return true;
  if (e === '.jpeg' && detectedExt === '.jpg') return true;
  return false;
}

/** ファイル先頭のバイト列から対応画像形式を判定する。非対応なら null。 */
export function detectImageExt(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return '.png';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) return '.webp';
  const gifHead = buf.subarray(0, 6).toString('ascii');
  if (gifHead === 'GIF87a' || gifHead === 'GIF89a') return '.gif';
  return null;
}

/** 安全な単一ファイル名へ整える（階層・制御文字・隠しファイルを排除）。 */
export function sanitizeImageName(rawName, fallbackExt = null) {
  const base = path.posix.basename(String(rawName || '').replaceAll('\\', '/'));
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '')
    .trim();
  if (!cleaned || cleaned.startsWith('.')) return null;
  const ext = path.extname(cleaned).toLowerCase();
  if (ALLOWED_EXTS.has(ext)) return cleaned;
  if (fallbackExt && ALLOWED_EXTS.has(fallbackExt)) {
    const stem = cleaned.replace(/\.[^.]+$/, '') || 'watercolor';
    return `${stem}${fallbackExt}`;
  }
  return null;
}

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

function uniqueName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const ext = path.extname(name);
  const stem = name.slice(0, -ext.length);
  let i = 2;
  while (used.has(`${stem}-${i}${ext}`)) i += 1;
  const candidate = `${stem}-${i}${ext}`;
  used.add(candidate);
  return candidate;
}

function overlapsExistingRange(start, end, ranges) {
  for (const [rs, re] of ranges) {
    if (start < re && end > rs) return true;
  }
  return false;
}

/** ZIP バッファから安全な画像ファイルだけを取り出す（method 0: 無圧縮 / method 8: deflate）。 */
export function extractZipImages(zipBuf, limits = {}) {
  const maxFiles = limits.maxFiles ?? MAX_ZIP_FILES;
  const maxEntries = limits.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxFileBytes = limits.maxFileBytes ?? MAX_SINGLE_IMAGE_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_TOTAL_EXTRACT_BYTES;

  const files = [];
  const skipped = [];
  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
    return { files, skipped: [{ name: 'archive.zip', reason: 'ZIP として読めません' }] };
  }

  const eocd = findEocdOffset(zipBuf);
  if (eocd < 0) {
    return { files, skipped: [{ name: 'archive.zip', reason: 'ZIP の末尾が見つかりません' }] };
  }

  const totalEntries = zipBuf.readUInt16LE(eocd + 10);
  const cdSize = zipBuf.readUInt32LE(eocd + 12);
  const cdOffset = zipBuf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize > zipBuf.length) {
    return { files, skipped: [{ name: 'archive.zip', reason: 'ZIP の目録が壊れています' }] };
  }
  if (totalEntries > maxEntries) {
    return { files, skipped: [{ name: 'archive.zip', reason: `ZIP 内の項目数が多すぎます（上限 ${maxEntries} 件）` }] };
  }

  let pos = cdOffset;
  let totalDecompressedBytes = 0;
  const used = new Set();
  const seenOffsets = new Set();
  const seenRanges = [];

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBuf.length || zipBuf.readUInt32LE(pos) !== 0x02014b50) {
      skipped.push({ name: `entry-${i}`, reason: 'ZIP の見出しが壊れています' });
      break;
    }
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const uncompSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOffset = zipBuf.readUInt32LE(pos + 42);
    const rawName = zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    const normalized = rawName.replaceAll('\\', '/');
    if (!normalized || normalized.endsWith('/') || normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
      continue;
    }

    const baseName = sanitizeImageName(normalized);
    if (!baseName) {
      skipped.push({ name: normalized, reason: '対応外のファイル形式です' });
      continue;
    }
    if (files.length >= maxFiles) {
      skipped.push({ name: baseName, reason: `一度に取り込める上限（${maxFiles}枚）を超えました` });
      continue;
    }
    if (uncompSize > maxFileBytes || (method === 0 && compSize > maxFileBytes)) {
      skipped.push({ name: baseName, reason: '1枚あたりのサイズが大きすぎます' });
      continue;
    }
    if (seenOffsets.has(localOffset)) {
      skipped.push({ name: baseName, reason: '重複したデータ位置を指しています' });
      continue;
    }
    if (localOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localOffset) !== 0x04034b50) {
      skipped.push({ name: baseName, reason: 'データ本体が壊れています' });
      continue;
    }
    const localNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuf.length) {
      skipped.push({ name: baseName, reason: 'データ本体が途切れています' });
      continue;
    }
    if (overlapsExistingRange(dataStart, dataEnd, seenRanges)) {
      skipped.push({ name: baseName, reason: '重なったデータ範囲を指しています' });
      continue;
    }
    const remaining = maxTotalBytes - totalDecompressedBytes;
    if (remaining <= 0) {
      skipped.push({ name: baseName, reason: '合計サイズの上限を超えました' });
      break;
    }
    seenOffsets.add(localOffset);
    seenRanges.push([dataStart, dataEnd]);

    let data;
    try {
      const compSlice = zipBuf.subarray(dataStart, dataEnd);
      if (method === 0) {
        if (compSlice.length > maxFileBytes || compSlice.length > remaining) {
          skipped.push({ name: baseName, reason: 'サイズ上限を超えました' });
          continue;
        }
        data = Buffer.from(compSlice);
      } else if (method === 8) {
        data = inflateRawSync(compSlice, { maxOutputLength: Math.min(maxFileBytes, remaining) });
      } else {
        skipped.push({ name: baseName, reason: '未対応の圧縮方式です' });
        continue;
      }
    } catch (err) {
      if (method === 8 && err?.code === 'ERR_BUFFER_TOO_LARGE') {
        totalDecompressedBytes += Math.min(maxFileBytes, remaining);
        skipped.push({ name: baseName, reason: '解凍後のサイズが上限を超えました' });
        if (totalDecompressedBytes >= maxTotalBytes) break;
        continue;
      }
      skipped.push({ name: baseName, reason: '解凍に失敗したか上限を超えました' });
      continue;
    }

    // 不正・偽装エントリでも解凍した実バイト数を即時加算して ZIP ボムを防ぐ
    totalDecompressedBytes += data.length;
    if (data.length > maxFileBytes || totalDecompressedBytes > maxTotalBytes) {
      skipped.push({ name: baseName, reason: '合計サイズの上限を超えました' });
      break;
    }

    const detectedExt = detectImageExt(data);
    if (!detectedExt) {
      skipped.push({ name: baseName, reason: '画像データではありません' });
      continue;
    }
    if (!extMatches(path.extname(baseName), detectedExt)) {
      skipped.push({ name: baseName, reason: '拡張子と中身が一致しません' });
      continue;
    }
    files.push({ name: uniqueName(baseName, used), data });
  }

  return { files, skipped };
}

/** ZIP または単体画像を media/watercolor/ に保存する（既存ファイルは上書きせず別名にする）。 */
export async function importWatercolorBuffer({ root, filename = 'upload.bin', buffer }) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const targetDir = path.join(root, 'media', WATERCOLOR_SUBDIR);
  await mkdir(targetDir, { recursive: true });

  const existingNames = new Set(await readdir(targetDir).catch(() => []));
  const isZip = String(filename).toLowerCase().endsWith('.zip')
    || (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50);

  let entries = [];
  let skipped = [];
  if (isZip) {
    const res = extractZipImages(buf);
    entries = res.files;
    skipped = res.skipped;
  } else {
    const detectedExt = detectImageExt(buf);
    if (!detectedExt) {
      return { added: [], skipped: [{ name: String(filename), reason: '対応する画像（JPG/PNG/WebP/GIF）または ZIP ではありません' }] };
    }
    if (buf.length > MAX_SINGLE_IMAGE_BYTES) {
      return { added: [], skipped: [{ name: String(filename), reason: '1枚あたりのサイズが大きすぎます' }] };
    }
    const baseName = sanitizeImageName(filename, detectedExt) || `watercolor${detectedExt}`;
    const safeName = extMatches(path.extname(baseName), detectedExt)
      ? baseName
      : `${baseName.replace(/\.[^.]+$/, '') || 'watercolor'}${detectedExt}`;
    entries = [{ name: safeName, data: buf }];
  }

  const added = [];
  for (const entry of entries) {
    const destName = uniqueName(entry.name, existingNames);
    const dest = path.resolve(targetDir, destName);
    if (!dest.startsWith(path.resolve(targetDir) + path.sep)) {
      skipped.push({ name: entry.name, reason: '不正な保存先です' });
      continue;
    }
    await writeFile(dest, entry.data);
    added.push(destName);
  }
  return { added, skipped };
}

/** media/watercolor/ 内の取り込み済み水彩画一覧を返す。 */
export async function listWatercolors(root) {
  const targetDir = path.join(root, 'media', WATERCOLOR_SUBDIR);
  let names = [];
  try {
    names = (await readdir(targetDir)).sort((a, b) => a.localeCompare(b, 'en'));
  } catch {
    return [];
  }
  const items = [];
  for (const file of names) {
    if (file.startsWith('.')) continue;
    const ext = path.extname(file).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) continue;
    const st = await stat(path.join(targetDir, file)).catch(() => null);
    if (!st?.isFile() || st.size > MAX_SINGLE_IMAGE_BYTES) continue;
    items.push(describeWatercolorItem({
      filename: file,
      url: `/media/${WATERCOLOR_SUBDIR}/${encodeURIComponent(file)}`,
    }));
  }
  return items;
}
