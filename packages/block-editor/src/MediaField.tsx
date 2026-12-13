import { useState } from "react";
import type { CustomField } from "@puckeditor/core";
import { useHost, useRenderData, type MediaAsset, type MediaKind } from "./context.tsx";

const box = { border: "1px solid #ddd", borderRadius: 6, padding: 8, fontSize: 13 } as const;

const action = { textDecoration: "underline", background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: 13, color: "#0b6b42" } as const;

/** What a chosen file looks like in a settings field: the picture itself (never its link or id), Replace and Remove. */
export function MediaPreview({ url, kind = "image", busy, onReplace, onRemove }: { url: string | undefined; kind?: MediaKind | undefined; busy?: boolean | undefined; onReplace?: (() => void) | undefined; onRemove: () => void }) {
  const media = { width: "100%", maxHeight: 140, borderRadius: 4, marginBottom: 8, display: "block", background: "#f4f4f5" } as const;
  return (
    <>
      {!url ? (
        <p style={{ margin: "0 0 8px", color: "#666" }}>Loading preview…</p>
      ) : kind === "video" ? (
        <video src={url} controls preload="metadata" style={media} />
      ) : kind === "document" ? (
        <p style={{ margin: "0 0 8px" }}>📄 Document selected</p>
      ) : (
        <img src={url} alt="Selected picture" style={{ ...media, objectFit: "contain" }} />
      )}
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        {onReplace ? (
          <button type="button" onClick={onReplace} disabled={busy} style={{ ...action, cursor: busy ? "wait" : "pointer" }}>
            {busy ? "Opening…" : "Replace"}
          </button>
        ) : null}
        <button type="button" onClick={onRemove} style={{ ...action, color: "#b00020" }}>
          Remove
        </button>
      </div>
    </>
  );
}

/**
 * "Paste a link instead" for a picture or video that is not in the library. The value is saved when the box is left or
 * Enter is pressed, never per keystroke: a half-typed link is not valid and would swap the box for a broken preview.
 */
export function PasteLink({ label, onCommit }: { label: string; onCommit: (url: string) => void }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const commit = () => {
    const url = draft.trim();
    if (!url) return setError("");
    if (!/^https:\/\/\S+\.\S+$/i.test(url)) return setError("Use a full link starting with https://");
    setError("");
    setDraft("");
    onCommit(url);
  };
  return (
    <div style={{ marginTop: 6 }}>
      <input
        type="url"
        inputMode="url"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        placeholder="Or paste a link (https://…)"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            commit();
          }
        }}
        style={{ width: "100%", boxSizing: "border-box", padding: "4px 8px", fontSize: 12, border: "1px solid #e4e4e7", borderRadius: 6 }}
      />
      {error ? (
        <p role="alert" style={{ color: "#b00020", fontSize: 12, margin: "4px 0 0" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface PickerProps {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  label: string;
  accept?: MediaKind[] | undefined;
}

export function Picker({
  value,
  onChange,
  label,
  accept = ["image"],
}: PickerProps) {
  const host = useHost();
  const { media } = useRenderData();
  const [openLegacy, setOpenLegacy] = useState(false);
  const [legacyAssets, setLegacyAssets] = useState<MediaAsset[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!host?.pickMedia && !host?.listMedia) {
    return (
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{label}</div>
        <p style={{ ...box, color: "#666", margin: 0 }}>
          Stores add their own media after activating this theme.
        </p>
      </div>
    );
  }

  const choose = async () => {
    setError("");
    if (host?.pickMedia) {
      setBusy(true);
      try {
        const assets = await host.pickMedia({
          accept,
          multiple: false,
          selected: value ? [value] : [],
        });
        if (assets && assets.length > 0 && assets[0]) {
          onChange(assets[0].id);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to select media");
      } finally {
        setBusy(false);
      }
      return;
    }

    // Legacy fallback
    if (host?.listMedia) {
      setOpenLegacy(true);
      try {
        setLegacyAssets(await host.listMedia());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load images");
      }
    }
  };

  const uploadLegacy = async (file: File) => {
    if (!host?.uploadMedia) return;
    setBusy(true);
    setError("");
    try {
      const asset = await host.uploadMedia(file);
      setLegacyAssets((prev) => [asset, ...(prev ?? [])]);
      onChange(asset.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  const currentUrl = value ? (media[value] ?? legacyAssets?.find((a) => a.id === value)?.url) : undefined;
  const kind: MediaKind = (accept.length === 1 ? accept[0] : undefined) ?? "image";

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{label}</div>
      <div style={box}>
        {value ? (
          <MediaPreview url={currentUrl} kind={kind} busy={busy} onReplace={choose} onRemove={() => onChange(undefined)} />
        ) : (
          <>
            <p style={{ margin: "0 0 8px", color: "#666" }}>{`No ${accept.join("/")} selected`}</p>
            <button type="button" onClick={choose} disabled={busy} style={{ ...action, cursor: busy ? "wait" : "pointer" }}>
              {busy ? "Opening…" : `Choose ${accept[0] ?? "file"}`}
            </button>
          </>
        )}
        {!host?.pickMedia && host?.uploadMedia ? (
          <label style={{ display: "inline-block", marginTop: 6, textDecoration: "underline", cursor: "pointer", color: "#0b6b42" }}>
            {busy ? "Uploading…" : "Upload"}
            <input
              type="file"
              accept={accept.map((k) => (k === "image" ? "image/*" : k === "video" ? "video/*" : "*/*")).join(",")}
              hidden
              disabled={busy}
              onChange={(e) => e.target.files?.[0] && void uploadLegacy(e.target.files[0])}
            />
          </label>
        ) : null}
        {error ? (
          <p role="alert" style={{ color: "#b00020", margin: "6px 0 0" }}>
            {error}
          </p>
        ) : null}
        {openLegacy ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 8, maxHeight: 220, overflow: "auto" }}>
            {legacyAssets === null ? <span>Loading…</span> : null}
            {legacyAssets?.length === 0 ? <span>No images yet. Upload one.</span> : null}
            {legacyAssets?.map((a) => (
              <button
                key={a.id}
                type="button"
                title={a.alt ?? ""}
                onClick={() => {
                  onChange(a.id);
                  setOpenLegacy(false);
                }}
                style={{ padding: 0, border: a.id === value ? "2px solid #0b6b42" : "1px solid #ddd", borderRadius: 4, overflow: "hidden", aspectRatio: "1 / 1" }}
              >
                <img src={a.url} alt={a.alt ?? ""} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function GalleryPicker({
  value = [],
  onChange,
  label,
  max,
}: {
  value: unknown[] | undefined;
  onChange: (v: unknown[] | undefined) => void;
  label: string;
  max?: number | undefined;
}) {
  const host = useHost();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!host?.pickMedia) {
    return (
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{label}</div>
        <p style={{ ...box, color: "#666", margin: 0 }}>
          Stores add their own media after activating this theme.
        </p>
      </div>
    );
  }

  const choose = async () => {
    const pick = host?.pickMedia;
    if (!pick) return;
    setError("");
    setBusy(true);
    try {
      const currentIds = (value ?? [])
        .map((v) => (typeof v === "string" ? v : (v as { mediaId?: string })?.mediaId))
        .filter((id): id is string => typeof id === "string" && Boolean(id));

      const selected = await pick({
        accept: ["image"],
        multiple: true,
        max,
        selected: currentIds,
      });

      if (!selected) return;

      if (value && value.length > 0 && typeof value[0] === "object" && value[0] !== null && "mediaId" in value[0]) {
        const existingMap = new Map((value as Array<{ mediaId: string }>).map((it) => [it.mediaId, it]));
        const next = selected.map((s) => existingMap.get(s.id) ?? { mediaId: s.id, caption: s.alt ?? "" });
        onChange(next);
      } else {
        onChange(selected.map((s) => s.id));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to select images");
    } finally {
      setBusy(false);
    }
  };

  const count = (value ?? []).length;

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{label}</div>
      <div style={box}>
        <p style={{ margin: "0 0 8px", color: "#666" }}>
          {count > 0 ? `${count} image${count === 1 ? "" : "s"} selected` : "No images selected"}
        </p>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button
            type="button"
            onClick={choose}
            disabled={busy}
            style={{
              textDecoration: "underline",
              background: "none",
              border: 0,
              padding: 0,
              cursor: busy ? "not-allowed" : "pointer",
              fontSize: 13,
              color: "#0b6b42",
            }}
          >
            {busy ? "Opening…" : count > 0 ? "Manage images" : "Select images"}
          </button>
          {count > 0 ? (
            <button
              type="button"
              onClick={() => onChange([])}
              style={{
                textDecoration: "underline",
                background: "none",
                border: 0,
                padding: 0,
                cursor: "pointer",
                fontSize: 13,
                color: "#b00020",
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" style={{ color: "#b00020", margin: "6px 0 0" }}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The Image widget's "picture from a link": a box to paste into, then the picture with Remove (the link itself is not shown). */
export const imageLinkField = (label = "Image link"): CustomField<string | undefined> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{label}</div>
      {value ? (
        <div style={box}>
          <MediaPreview url={value} onRemove={() => onChange("")} />
        </div>
      ) : (
        <PasteLink label={label} onCommit={onChange} />
      )}
    </div>
  ),
});

/** Puck custom field that stores a media id (never a URL: URLs are resolved at render time). */
export const mediaField = (label: string): CustomField<string | undefined> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <Picker label={label} value={value} onChange={onChange} accept={["image"]} />,
});

/** Custom field for picking video files from the media library. */
export const videoMediaField = (label = "Video"): CustomField<string | undefined> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <Picker label={label} value={value} onChange={onChange} accept={["video"]} />,
});

/** Custom field for picking document files from the media library. */
export const fileMediaField = (label = "Document"): CustomField<string | undefined> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => <Picker label={label} value={value} onChange={onChange} accept={["document"]} />,
});

/** Custom field for picking multiple images from the media library. */
export const galleryMediaField = (
  label = "Images",
  opts?: { max?: number | undefined },
): CustomField<unknown[] | undefined> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => (
    <GalleryPicker label={label} value={value} onChange={onChange} max={opts?.max} />
  ),
});
