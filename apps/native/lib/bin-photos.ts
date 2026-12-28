// Bin photos: pick or take one, shrink it like the drop-off photo, upload it to the bin, and
// load the list. Images need the session cookie, so screens pass authHeaders to expo-image.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";

import { api, authHeaders } from "@/lib/api";
import { failure, send, settle } from "@/lib/http";

export interface BinPhoto {
  id: string;
  code: string;
  contentType: string;
  bytes: number;
  addedBy: string | null;
  createdAt: string;
  canDelete: boolean;
}

const MAX_EDGE = 1600;

const shrink = async (asset: ImagePicker.ImagePickerAsset) => {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_EDGE) {
    context.resize(
      asset.width >= asset.height ? { width: MAX_EDGE } : { height: MAX_EDGE }
    );
  }
  const image = await context.renderAsync();
  return image.saveAsync({ compress: 0.82, format: SaveFormat.JPEG });
};

export const photoUrl = (orderId: string, photoId: string) =>
  api.orders[":id"].photos[":photoId"]
    .$url({ param: { id: orderId, photoId } })
    .toString();

/** Opens the camera (falling back to the library when there is none) and returns one photo. */
export const pickPhoto = async (from: "camera" | "library") => {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.6,
  };
  if (from === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      return { error: "Allow the camera in Settings to add a photo." } as const;
    }
  }
  try {
    const picked =
      from === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = picked.canceled ? undefined : picked.assets[0];
    return asset ? ({ asset } as const) : ({ canceled: true } as const);
  } catch {
    // The simulator has no camera; the library still works there.
    return {
      error: "The camera isn't available. Pick from your library instead.",
    } as const;
  }
};

export const uploadPhoto = async (
  orderId: string,
  code: string,
  asset: ImagePicker.ImagePickerAsset
): Promise<{ photo: BinPhoto } | { error: string }> => {
  try {
    const small = await shrink(asset).catch(() => null);
    const file = await fetch(small?.uri ?? asset.uri);
    const blob = await file.blob();
    const reply = await send<{ photo?: BinPhoto; error?: string } | null>(
      api.orders[":id"].bins[":code"].photos.$url({
        param: { id: orderId, code },
      }),
      {
        method: "POST",
        body: blob,
        headers: {
          "Content-Type": small
            ? "image/jpeg"
            : (asset.mimeType ?? "image/jpeg"),
        },
      }
    );
    if (reply.ok && reply.body?.photo) {
      return { photo: reply.body.photo };
    }
    return { error: failure(reply, "Couldn't upload the photo.") };
  } catch {
    return { error: "Couldn't upload the photo." };
  }
};

export const deletePhoto = (orderId: string, photoId: string) =>
  settle(
    api.orders[":id"].photos[":photoId"].$delete({
      param: { id: orderId, photoId },
    })
  );

/** The bin's photos, plus the headers expo-image needs to load them. */
export const useBinPhotos = (orderId: string | undefined, code: string) => {
  const [photos, setPhotos] = useState<BinPhoto[]>([]);
  const [headers, setHeaders] = useState<Record<string, string>>({});
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!orderId) {
      return;
    }
    let live = true;
    const load = async () => {
      const [reply, auth] = await Promise.all([
        settle(
          api.orders[":id"].bins[":code"].photos.$get({
            param: { id: orderId, code },
          })
        ),
        authHeaders(),
      ]);
      if (!live) {
        return;
      }
      setHeaders(auth);
      if (reply.ok && reply.body && "photos" in reply.body) {
        setPhotos(reply.body.photos as BinPhoto[]);
      } else {
        setUnavailable(reply.status === 503);
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [orderId, code]);

  return { photos, setPhotos, headers, unavailable };
};
