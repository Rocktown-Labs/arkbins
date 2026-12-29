// Native Liquid Glass header for hero screens (mockup 05): the diamond + wordmark on the
// left, and a tap-to-open glass ellipsis menu on the right. Built on Stack.Toolbar so iOS 26
// draws the real interactive glass button and system menu.
import { Stack, useRouter } from "expo-router";
import type { SFSymbol } from "expo-symbols";

import { Wordmark } from "@/components/vibrant/hero";
import { haptic } from "@/components/vibrant/motion";
import { useMove } from "@/contexts/move-context";
import { authClient } from "@/lib/auth-client";
import { forgetPhone } from "@/lib/push";
import { useMe } from "@/lib/session";
import { useStatusBarOnFocus } from "@/lib/status-bar";
import { C } from "@/theme/tokens";

export interface HeaderAction {
  key: string;
  label: string;
  icon: SFSymbol;
  onPress: () => void;
  destructive?: boolean;
  hidden?: boolean;
}

const NO_ACTIONS: HeaderAction[] = [];

export const AppHeader = ({
  wordmark = "ARKBINS",
  onBack,
  actions = NO_ACTIONS,
  menuTitle,
}: {
  wordmark?: "ARKBINS" | "CREW";
  /** Shows a glass back chevron in place of the wordmark (Book steps 2 to 4). */
  onBack?: () => void;
  /** Screen actions listed above the app-wide items. */
  actions?: HeaderAction[];
  menuTitle?: string;
}) => {
  // Every AppHeader screen has a dark hero top, so the clock needs light text.
  useStatusBarOnFocus("light");
  const router = useRouter();
  const { session, isCrew } = useMe();
  const signedIn = Boolean(session.data?.user);
  // During a move the Move and Bins tabs replace Book and Orders.
  const moving = Boolean(useMove().order);
  const global: HeaderAction[] = [
    {
      key: "book",
      label: "Book bins",
      icon: "shippingbox",
      hidden: moving,
      onPress: () => router.navigate("/"),
    },
    {
      key: "orders",
      label: "My orders",
      icon: "list.bullet.clipboard",
      hidden: moving || !signedIn,
      onPress: () => router.navigate("/orders"),
    },
    {
      key: "crew",
      label: "Crew mode",
      icon: "qrcode.viewfinder",
      hidden: !isCrew,
      onPress: () => router.navigate("/crew"),
    },
    {
      key: "account",
      label: signedIn ? "Settings" : "Sign in",
      icon: "person.crop.circle",
      onPress: () => router.navigate("/account"),
    },
  ];
  return (
    <>
      <Stack.Toolbar placement="left">
        {onBack ? (
          <Stack.Toolbar.Button
            icon="chevron.left"
            accessibilityLabel="Back"
            tintColor={C.cream}
            onPress={() => {
              haptic.select();
              onBack();
            }}
          />
        ) : (
          <Stack.Toolbar.View hidesSharedBackground>
            <Wordmark label={wordmark} />
          </Stack.Toolbar.View>
        )}
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu
          icon="ellipsis"
          accessibilityLabel="Menu"
          tintColor={C.cream}
          title={menuTitle}
        >
          {actions.length > 0 ? (
            <Stack.Toolbar.Menu inline title={menuTitle}>
              {actions.map((a) => (
                <Stack.Toolbar.MenuAction
                  key={a.key}
                  icon={a.icon}
                  destructive={a.destructive}
                  hidden={a.hidden}
                  onPress={() => a.onPress()}
                >
                  {a.label}
                </Stack.Toolbar.MenuAction>
              ))}
            </Stack.Toolbar.Menu>
          ) : null}
          <Stack.Toolbar.Menu inline>
            {global.map((a) => (
              <Stack.Toolbar.MenuAction
                key={a.key}
                icon={a.icon}
                hidden={a.hidden}
                onPress={() => a.onPress()}
              >
                {a.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          {signedIn ? (
            <Stack.Toolbar.MenuAction
              icon="rectangle.portrait.and.arrow.right"
              destructive
              onPress={() => {
                // The Crew tab hides once signed out, so land on Book.
                void forgetPhone()
                  .then(() => authClient.signOut())
                  .catch(() => null)
                  .finally(() => router.replace("/"));
              }}
            >
              Sign out
            </Stack.Toolbar.MenuAction>
          ) : null}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );
};
