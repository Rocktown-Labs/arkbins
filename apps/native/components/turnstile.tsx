// Cloudflare Turnstile inside a WebView. The server asks for a token on checkout and on
// magic-link sign-in in production. The page loads as https://arkbins.com so the widget
// runs on a hostname the site key allows. With no site key (previews, local) it renders
// nothing and the server skips the check.
import { useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";

const page = (siteKey: string, action: string) => `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ready&render=explicit" async defer></script>
<style>html,body{margin:0;background:transparent;display:flex;justify-content:center}</style></head>
<body><div id="slot"></div><script>
function send(type, token){window.ReactNativeWebView.postMessage(JSON.stringify({type:type,token:token||""}));}
function ready(){turnstile.render("#slot",{sitekey:${JSON.stringify(siteKey)},action:${JSON.stringify(action)},
callback:function(t){send("token",t)},"expired-callback":function(){send("expired")},"error-callback":function(){send("error")}});}
</script></body></html>`;

export const Turnstile = ({
  siteKey,
  action,
  resetKey,
  onToken,
}: {
  siteKey: string;
  action: "checkout" | "magic-link";
  resetKey: number;
  onToken: (token: string) => void;
}) => {
  const [height, setHeight] = useState(72);
  if (!siteKey) {
    return null;
  }
  return (
    <View style={{ height }} accessibilityLabel="Security check">
      <WebView
        key={resetKey}
        originWhitelist={["*"]}
        source={{ html: page(siteKey, action), baseUrl: "https://arkbins.com" }}
        style={{ backgroundColor: "transparent" }}
        scrollEnabled={false}
        onError={() => onToken("")}
        onHttpError={() => onToken("")}
        onMessage={(event) => {
          try {
            const data = JSON.parse(event.nativeEvent.data) as {
              type: string;
              token: string;
            };
            onToken(data.type === "token" ? data.token : "");
            setHeight(data.type === "error" ? 120 : 72);
          } catch {
            onToken("");
          }
        }}
      />
    </View>
  );
};
