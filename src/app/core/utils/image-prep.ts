/**
 * Browser-side photo preparation for uploads (keeps the server light and the gallery fast):
 *  • the photo is re-encoded to JPEG, longest side ≤ 2000px (phone photos 4–8 MB → ~0.4–0.8 MB),
 *    which also strips camera metadata such as the GPS location;
 *  • a ≈480px preview (~30–60 KB) is made for the gallery grid;
 *  • the camera date (EXIF DateTimeOriginal) is read so old photos land on the right day of the timeline.
 */
export interface PreparedPhoto {
  blob: Blob; name: string; thumb: Blob; width: number; height: number;
  /** yyyy-MM-dd from the camera, else from the file's modified date. */
  takenOn: string;
}

const MAX_DIM = 2000;
const THUMB_DIM = 480;

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const [source, exifDate] = await Promise.all([decode(file), readExifDate(file)]);
  try {
    const { width: w, height: h } = source;
    const full = await encode(source, w, h, MAX_DIM, 0.85);
    const thumb = await encode(source, w, h, THUMB_DIM, 0.72);
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'صورة';
    return {
      blob: full.blob, thumb: thumb.blob, width: full.width, height: full.height, name: `${baseName}.jpg`,
      takenOn: exifDate ?? isoDay(new Date(file.lastModified || Date.now())),
    };
  } finally {
    if ('close' in source) (source as ImageBitmap).close();
  }
}

type Source = ImageBitmap | HTMLImageElement;

/** Decodes with the camera orientation applied (portrait photos stay upright). */
async function decode(file: File): Promise<Source> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

async function encode(src: Source, w: number, h: number, maxDim: number, quality: number) {
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', quality));
  canvas.width = canvas.height = 0;   // release the bitmap memory right away (matters on phones)
  return { blob, width, height };
}

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Reads EXIF DateTimeOriginal (or DateTime) from a JPEG — only the first 128 KB are read. */
export async function readExifDate(file: Blob): Promise<string | null> {
  try {
    const buf = await file.slice(0, 128 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
    let off = 2;
    while (off + 4 <= v.byteLength) {
      const marker = v.getUint16(off);
      const len = v.getUint16(off + 2);
      if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10);   // "Exif"
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) break;   // start of image data
      off += 2 + len;
    }
  } catch { /* not readable → no date */ }
  return null;
}

function parseTiff(v: DataView, tiff: number): string | null {
  const le = v.getUint16(tiff) === 0x4949;
  const u16 = (o: number) => v.getUint16(o, le);
  const u32 = (o: number) => v.getUint32(o, le);
  const readAscii = (o: number, n: number) => {
    let s = '';
    for (let i = 0; i < n && o + i < v.byteLength; i++) { const c = v.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); }
    return s;
  };
  const scan = (ifd: number, tags: number[]) => {
    const found: Record<number, number> = {};
    if (ifd + 2 > v.byteLength) return found;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > v.byteLength) break;
      const tag = u16(e);
      if (tags.includes(tag)) found[tag] = e;
    }
    return found;
  };
  const toDay = (entry: number | undefined) => {
    if (entry === undefined) return null;
    const s = readAscii(tiff + u32(entry + 8), 19);           // "YYYY:MM:DD HH:MM:SS"
    const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s);
    return m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}` : null;
  };
  const ifd0 = scan(tiff + u32(tiff + 4), [0x8769, 0x0132]);
  if (ifd0[0x8769] !== undefined) {
    const exif = scan(tiff + u32(ifd0[0x8769] + 8), [0x9003, 0x9004]);
    const d = toDay(exif[0x9003]) ?? toDay(exif[0x9004]);
    if (d) return d;
  }
  return toDay(ifd0[0x0132]);
}
