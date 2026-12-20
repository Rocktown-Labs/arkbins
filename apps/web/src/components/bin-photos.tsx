import { useCallback, useEffect, useState } from "react";
import type { ChangeEvent } from "react";

import type { ListedPhoto } from "../../../server/src/photo-store";

const baseURL = import.meta.env.VITE_SERVER_URL || "http://localhost:3000";
const MAX_EDGE = 1600;

const api = (path: string, init: RequestInit = {}) =>
  fetch(`${baseURL}/api${path}`, { credentials: "include", ...init });

const errorOf = async (response: Response, fallback: string) => {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : fallback;
};

// Phone photos are often 4-8 MB; send a 1600px JPEG instead. Falls back to the original file
// when the browser cannot decode it (the server still checks type and size).
export const shrinkPhoto = async (file: File): Promise<Blob> => {
  if (typeof OffscreenCanvas === "undefined") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(
      Math.round(bitmap.width * scale),
      Math.round(bitmap.height * scale)
    );
    const context = canvas.getContext("2d");
    try {
      // No 2D context would upload a blank JPEG, so keep the original instead.
      if (!context) {
        return file;
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
    return await canvas.convertToBlob({ quality: 0.82, type: "image/jpeg" });
  } catch {
    return file;
  }
};

interface Shown extends ListedPhoto {
  url: string;
}

// Loads each photo with the session cookie and shows it from a local blob URL, so images work
// across the web and API origins without exposing a public link.
const orderPath = (orderId: string) => `/orders/${encodeURIComponent(orderId)}`;

const loadImage = async (orderId: string, photo: ListedPhoto) => {
  try {
    const image = await api(`${orderPath(orderId)}/photos/${photo.id}`);
    return image.ok ? URL.createObjectURL(await image.blob()) : "";
  } catch {
    return "";
  }
};

const loadPhotos = async (orderId: string, code: string) => {
  const list = await api(
    `${orderPath(orderId)}/bins/${encodeURIComponent(code)}/photos`
  );
  if (!list.ok) {
    return { error: await errorOf(list, "Couldn’t load photos."), photos: [] };
  }
  const { photos } = (await list.json()) as { photos: ListedPhoto[] };
  // One failed image shows as "unavailable" instead of failing the list, so no blob URL leaks.
  const shown = await Promise.all(
    photos.map(async (photo) => ({
      ...photo,
      url: await loadImage(orderId, photo),
    }))
  );
  return { error: "", photos: shown };
};

export const BinPhotos = ({
  code,
  orderId,
}: {
  code: string;
  orderId: string;
}) => {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<Shown[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(
    (isCurrent: () => boolean = () => true) =>
      loadPhotos(orderId, code)
        .then(({ error, photos }) => {
          if (isCurrent()) {
            setShown(photos);
            setNote(error);
          } else {
            for (const p of photos) {
              URL.revokeObjectURL(p.url);
            }
          }
          return null;
        })
        .catch(() => {
          if (isCurrent()) {
            setNote("Couldn’t reach ArkBins.");
          }
        }),
    [orderId, code]
  );
  useEffect(() => {
    if (!open) {
      return;
    }
    let current = true;
    void refresh(() => current);
    return () => {
      current = false;
    };
  }, [open, refresh]);
  // Blob URLs hold image bytes in memory until revoked: free the previous set on every change.
  useEffect(
    () => () => {
      for (const p of shown) {
        URL.revokeObjectURL(p.url);
      }
    },
    [shown]
  );

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const [file] = event.target.files ?? [];
    event.target.value = "";
    if (!file) {
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const blob = await shrinkPhoto(file);
      const response = await api(
        `${orderPath(orderId)}/bins/${encodeURIComponent(code)}/photos`,
        {
          body: blob,
          headers: { "Content-Type": blob.type || file.type },
          method: "POST",
        }
      );
      if (response.ok) {
        await refresh();
      } else {
        setNote(await errorOf(response, "Couldn’t save that photo."));
      }
    } catch {
      setNote("Couldn’t reach ArkBins. Try again.");
    }
    setBusy(false);
  };

  const remove = async (photo: Shown) => {
    setBusy(true);
    setNote("");
    const response = await api(`${orderPath(orderId)}/photos/${photo.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (response?.ok) {
      await refresh();
    } else {
      setNote(
        response
          ? await errorOf(response, "Couldn’t delete that photo.")
          : "Couldn’t reach ArkBins."
      );
    }
    setBusy(false);
  };

  return (
    <div className="bin-photos">
      <button
        aria-expanded={open}
        type="button"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "Hide photos" : "Photos"}
      </button>
      {open && (
        <>
          <ul>
            {shown.map((photo) => (
              <li key={photo.id}>
                {photo.url ? (
                  <img alt={`Inside ${code}`} src={photo.url} />
                ) : (
                  <span>Photo unavailable</span>
                )}
                {photo.canDelete && (
                  <button
                    aria-label={`Delete photo from ${code}`}
                    disabled={busy}
                    type="button"
                    onClick={() => remove(photo)}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          <label className="bin-photo-add">
            {busy ? "Saving…" : "Add a photo"}
            <input
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              disabled={busy}
              type="file"
              onChange={upload}
            />
          </label>
        </>
      )}
      {note && <output>{note}</output>}
    </div>
  );
};
