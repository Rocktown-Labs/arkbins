// Camera QR scanner for bin stickers. Each sticker is read once until it leaves the frame
// for a moment, so holding the phone still does not resend the same code.
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef } from "react";
import { View } from "react-native";

import { Button, Hint } from "@/components/ui";

export const Scanner = ({
  onScan,
  onClose,
}: {
  onScan: (raw: string) => void;
  onClose: () => void;
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const last = useRef({ data: "", at: 0 });
  if (!permission) {
    return null;
  }
  if (!permission.granted) {
    return (
      <View className="gap-2">
        <Hint>
          ArkBins needs the camera to read bin stickers. You can also type the
          code.
        </Hint>
        <Button
          label="Allow camera"
          onPress={() => {
            void requestPermission();
          }}
        />
        <Button label="Close" tone="secondary" onPress={onClose} />
      </View>
    );
  }
  return (
    <View className="gap-2">
      <View className="bg-pine-deep h-64 overflow-hidden rounded-2xl">
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => {
            const now = Date.now();
            if (data === last.current.data && now - last.current.at < 2500) {
              return;
            }
            last.current = { data, at: now };
            onScan(data);
          }}
        />
      </View>
      <Button label="Close camera" tone="secondary" onPress={onClose} />
    </View>
  );
};
