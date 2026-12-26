import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createR2Client, getR2Config, type R2ClientConfig } from "../media/storage.ts";
import { getReturnPhotoStorageConfig } from "../orders/return-photos.ts";

/**
 * Business certificates (ADR-077): the private bucket only (no public address), read through a signed link that lives
 * for one minute. Layout `compliance/<tenantId>/<kind>/<id>.<ext>`, outside `tenants/` so the return-photo clean-up rule
 * never touches it.
 */

export const CERTIFICATE_MAX_BYTES = 5 * 1024 * 1024;

const TYPES = {
  pdf: { mime: "application/pdf", magic: (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 },
  jpg: { mime: "image/jpeg", magic: (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { mime: "image/png", magic: (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
} as const;

export type CertificateExt = keyof typeof TYPES;
export const CERTIFICATE_MIMES = Object.values(TYPES).map((t) => t.mime);

export function certificateExt(mime: string): CertificateExt {
  const found = (Object.keys(TYPES) as CertificateExt[]).find((k) => TYPES[k].mime === mime);
  if (!found) throw new Error("Bad Request: upload a PDF, JPG or PNG");
  return found;
}

export function certificateKey(tenantId: string, kind: string, id: string, ext: CertificateExt): string {
  return `compliance/${tenantId}/${kind}/${id}.${ext}`;
}

/** A key from a browser is only accepted when it is this store's own certificate of this kind. */
export function isOwnCertificateKey(key: string, tenantId: string, kind: string): boolean {
  return new RegExp(`^compliance/${tenantId}/${kind}/[0-9a-f-]{36}\\.(pdf|jpg|png)$`).test(key);
}

/** What the service needs from storage, so tests can stand in for the bucket. */
export interface CertificateStorage {
  presignUpload(key: string, mime: string, bytes: number): Promise<{ uploadUrl: string; headers: Record<string, string> }>;
  inspect(key: string): Promise<{ bytes: number; head: Uint8Array }>;
  presignView(key: string): Promise<string>;
  remove(key: string): Promise<void>;
}

export function r2CertificateStorage(override?: Partial<R2ClientConfig>): CertificateStorage {
  const open = () => {
    const cfg = getReturnPhotoStorageConfig(override);
    const full = cfg ? getR2Config(cfg) : null;
    if (!cfg || !full?.accessKeyId || !full.secretAccessKey) throw new Error("Bad Request: file uploads are not available yet");
    return { s3: createR2Client(cfg), bucket: full.bucketName ?? "" };
  };
  return {
    async presignUpload(key, mime, bytes) {
      const { s3, bucket } = open();
      const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mime, ContentLength: bytes }), { expiresIn: 900 });
      return { uploadUrl, headers: { "Content-Type": mime } };
    },
    async inspect(key) {
      const { s3, bucket } = open();
      try {
        const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-15" }));
        return { bytes: head.ContentLength ?? 0, head: (await res.Body?.transformToByteArray()) ?? new Uint8Array() };
      } catch (err) {
        throw new Error("Bad Request: the uploaded file was not found. Upload it again", { cause: err });
      }
    },
    async presignView(key) {
      const { s3, bucket } = open();
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentDisposition: "inline", ResponseCacheControl: "private, no-store" }), { expiresIn: 60 });
    },
    async remove(key) {
      const { s3, bucket } = open();
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export function certificateLooksRight(ext: CertificateExt, head: Uint8Array): boolean {
  return TYPES[ext].magic(head);
}
