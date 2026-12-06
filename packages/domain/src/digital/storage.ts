import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createR2Client, getR2Config, type R2ClientConfig } from "../media/storage.ts";
import { getReturnPhotoStorageConfig } from "../orders/return-photos.ts";
import { sanitizeDownloadFilename } from "../media/download.ts";

/**
 * Private storage for digital product files (ADR-060). They share the private bucket with return photos
 * (`R2_PRIVATE_BUCKET_NAME`, no public address) and are only ever read through a signed link that lives for one minute.
 * Layout: `digital/<tenantId>/<productId>/<assetId>.<ext>`. Deliberately not under `tenants/`: the bucket's 2-day clean-up rule for
 * unfinished return photos covers that prefix and must never touch sold files.
 */

export interface DigitalStorageOptions {
  s3Client?: S3Client | undefined;
  r2Config?: Partial<R2ClientConfig> | undefined;
}

interface FileType {
  mimes: string[];
  /** Checks the first bytes; absent for plain text types, which have no signature. */
  magic?: (b: Uint8Array) => boolean;
}

const ascii = (b: Uint8Array, at: number, s: string) => b.length >= at + s.length && [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;

/**
 * What a merchant may sell as a file. An allow-list on purpose: no programs or scripts (exe, msi, apk, bat, sh, js),
 * no SVG or HTML (they can run in a browser). The extension picks the type, the first bytes must agree.
 */
export const DIGITAL_FILE_TYPES: Record<string, FileType> = {
  pdf: { mimes: ["application/pdf"], magic: (b) => ascii(b, 0, "%PDF") },
  epub: { mimes: ["application/epub+zip"], magic: isZip },
  zip: { mimes: ["application/zip", "application/x-zip-compressed"], magic: isZip },
  docx: { mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"], magic: isZip },
  xlsx: { mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], magic: isZip },
  pptx: { mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"], magic: isZip },
  mp3: { mimes: ["audio/mpeg"], magic: (b) => ascii(b, 0, "ID3") || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0) },
  m4a: { mimes: ["audio/mp4", "audio/x-m4a"], magic: (b) => ascii(b, 4, "ftyp") },
  wav: { mimes: ["audio/wav", "audio/x-wav"], magic: (b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WAVE") },
  mp4: { mimes: ["video/mp4"], magic: (b) => ascii(b, 4, "ftyp") },
  mov: { mimes: ["video/quicktime"], magic: (b) => ascii(b, 4, "ftyp") || ascii(b, 4, "moov") || ascii(b, 4, "wide") },
  png: { mimes: ["image/png"], magic: (b) => b[0] === 0x89 && ascii(b, 1, "PNG") },
  jpg: { mimes: ["image/jpeg"], magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  jpeg: { mimes: ["image/jpeg"], magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  webp: { mimes: ["image/webp"], magic: (b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP") },
  gif: { mimes: ["image/gif"], magic: (b) => ascii(b, 0, "GIF8") },
  psd: { mimes: ["image/vnd.adobe.photoshop", "application/octet-stream"], magic: (b) => ascii(b, 0, "8BPS") },
  ttf: { mimes: ["font/ttf", "application/x-font-ttf", "application/octet-stream"], magic: (b) => b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0 },
  otf: { mimes: ["font/otf", "application/x-font-opentype", "application/octet-stream"], magic: (b) => ascii(b, 0, "OTTO") },
  woff2: { mimes: ["font/woff2", "application/octet-stream"], magic: (b) => ascii(b, 0, "wOF2") },
  txt: { mimes: ["text/plain"] },
  csv: { mimes: ["text/csv", "text/plain", "application/vnd.ms-excel"] },
};

export function digitalFileExtension(filename: string): string {
  const parts = filename.toLowerCase().trim().split(".");
  return parts.length > 1 ? (parts.pop() ?? "") : "";
}

/** Throws a Bad Request when the name/type cannot be sold; returns the extension and the content type we will store. */
export function checkDigitalFileType(filename: string, declaredMime: string): { ext: string; mime: string } {
  const ext = digitalFileExtension(filename);
  const t = DIGITAL_FILE_TYPES[ext];
  if (!t) {
    throw new Error(`Bad Request: ".${ext || "?"}" files cannot be sold here. Allowed: ${Object.keys(DIGITAL_FILE_TYPES).join(", ")}. Put programs and scripts in a zip and share a link instead.`);
  }
  const declared = declaredMime.toLowerCase().split(";")[0]?.trim() ?? "";
  // Browsers report odd types for some extensions, so an unknown declared type falls back to ours; a clearly different family is refused.
  const okFamily = !declared || declared === "application/octet-stream" || t.mimes.includes(declared) || declared.split("/")[0] === (t.mimes[0] ?? "").split("/")[0];
  if (!okFamily) throw new Error(`Bad Request: the file type "${declaredMime}" does not match ".${ext}".`);
  return { ext, mime: t.mimes[0] ?? "application/octet-stream" };
}

export function verifyDigitalMagic(ext: string, head: Uint8Array): boolean {
  const t = DIGITAL_FILE_TYPES[ext];
  if (!t) return false;
  if (!t.magic) {
    // Plain text: no NUL bytes in the first chunk.
    return !head.includes(0);
  }
  return t.magic(head);
}

export function digitalStorageConfig(opts?: DigitalStorageOptions): Partial<R2ClientConfig> | null {
  return getReturnPhotoStorageConfig(opts?.r2Config);
}

/** True when merchants can upload files (a private bucket is configured). Links, messages and keys never need it. */
export function isDigitalStorageConfigured(): boolean {
  return digitalStorageConfig() !== null;
}

function client(cfg: Partial<R2ClientConfig>, opts?: DigitalStorageOptions): { s3: S3Client; bucket: string } {
  const full = getR2Config(cfg);
  if (!opts?.s3Client && !(full.accessKeyId && full.secretAccessKey)) throw new Error("Bad Request: File storage is not configured.");
  return { s3: opts?.s3Client ?? createR2Client(cfg), bucket: full.bucketName ?? "" };
}

export function digitalStorageKey(tenantId: string, productId: string, assetId: string, ext: string): string {
  return `digital/${tenantId}/${productId}/${assetId}.${ext}`;
}

/** The key must belong to this tenant and product, so a forged asset row can never point at another store's file. */
export function isOwnDigitalKey(storageKey: string, tenantId: string, productId?: string): boolean {
  const prefix = `digital/${tenantId}/${productId ?? ""}`;
  return productId ? storageKey.startsWith(`${prefix}/`) : storageKey.startsWith(`digital/${tenantId}/`);
}

export async function presignDigitalUpload(
  p: { storageKey: string; mime: string; bytes: number },
  opts?: DigitalStorageOptions,
): Promise<{ uploadUrl: string; headers: Record<string, string>; expiresInSeconds: number }> {
  const cfg = digitalStorageConfig(opts);
  if (!cfg) throw new Error("Bad Request: File uploads are not available for this store yet.");
  const { s3, bucket } = client(cfg, opts);
  const expiresInSeconds = 1800;
  const uploadUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: bucket, Key: p.storageKey, ContentType: p.mime, ContentLength: p.bytes }),
    { expiresIn: expiresInSeconds },
  );
  return { uploadUrl, headers: { "Content-Type": p.mime }, expiresInSeconds };
}

/** What really landed in storage: its size and first bytes. Never trusts the browser. */
export async function inspectDigitalObject(storageKey: string, opts?: DigitalStorageOptions): Promise<{ bytes: number; head: Uint8Array }> {
  const cfg = digitalStorageConfig(opts);
  if (!cfg) throw new Error("Bad Request: File uploads are not available for this store yet.");
  const { s3, bucket } = client(cfg, opts);
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: storageKey }));
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: storageKey, Range: "bytes=0-63" }));
    const bytes = await res.Body?.transformToByteArray();
    return { bytes: head.ContentLength ?? 0, head: bytes ?? new Uint8Array() };
  } catch (err) {
    throw new Error("Bad Request: The uploaded file was not found in storage. Please upload it again.", { cause: err });
  }
}

export async function deleteDigitalObject(storageKey: string, opts?: DigitalStorageOptions): Promise<void> {
  const cfg = digitalStorageConfig(opts);
  if (!cfg) return;
  const { s3, bucket } = client(cfg, opts);
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }));
}

/** A one-minute signed link that makes the browser save the file under its original name. */
export async function presignDigitalDownload(
  p: { storageKey: string; filename: string | null; mime: string | null },
  opts?: DigitalStorageOptions,
): Promise<string> {
  const cfg = digitalStorageConfig(opts);
  if (!cfg) throw new Error("Bad Request: File downloads are not available right now.");
  const { s3, bucket } = client(cfg, opts);
  const name = sanitizeDownloadFilename(p.filename, "download");
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: p.storageKey,
      ResponseContentDisposition: name.dispositionHeader,
      ResponseContentType: p.mime ?? "application/octet-stream",
      ResponseCacheControl: "private, no-store",
    }),
    { expiresIn: 60 },
  );
}
