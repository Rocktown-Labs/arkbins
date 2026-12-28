import { useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import type { StatusBarStyle } from "expo-status-bar";
import { useCallback, useEffect } from "react";

/**
 * Sets the clock and battery colour each time a screen comes into focus.
 * Dark-topped screens (the hero header, the camera) ask for "light";
 * cream screens ask for "dark".
 */
export const useStatusBarOnFocus = (style: StatusBarStyle) => {
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle(style);
    }, [style])
  );
};

/** Light status bar while a dark full-screen modal is open over a cream screen. */
export const useLightStatusBarWhileOpen = (open: boolean) => {
  useEffect(() => {
    if (!open) {
      return;
    }
    setStatusBarStyle("light");
    return () => {
      setStatusBarStyle("dark");
    };
  }, [open]);
};
