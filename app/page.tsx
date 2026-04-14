"use client";

import { supabase } from "@/lib/supabase";
import { useState, useEffect } from "react";

export default function Home() {
  const [session, setSession] = useState<any>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    (async () => {
      const { App } = await import("@capacitor/app");
      const { PushNotifications } = await import("@capacitor/push-notifications");

      // 起動時にリスナーを登録
      await PushNotifications.addListener("pushNotificationActionPerformed", (notification) => {
        console.log("notification tapped:", JSON.stringify(notification));
        const data = notification.notification.data;
        const url = data?.url ?? data?.data?.url;
        if (url) {
          alert("遷移先: " + url);
        }
      });

      App.addListener("appUrlOpen", async ({ url }) => {
        console.log("appUrlOpen:", url);
        if (url.startsWith("com.practice.app://auth-callback")) {
          const hashPart = url.split("#")[1];
          if (hashPart) {
            const params = new URLSearchParams(hashPart);
            const accessToken = params.get("access_token");
            const refreshToken = params.get("refresh_token");
            if (accessToken && refreshToken) {
              await supabase.auth.setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              });
              const { Browser } = await import("@capacitor/browser");
              await Browser.close();
              return;
            }
          }
          const urlObj = new URL(url.replace("com.practice.app://auth-callback", "https://dummy.com/auth-callback"));
          const code = urlObj.searchParams.get("code");
          if (code) {
            await supabase.auth.exchangeCodeForSession(code);
            const { Browser } = await import("@capacitor/browser");
            await Browser.close();
          }
        }
      });
    })();

    return () => subscription.unsubscribe();
  }, []);

  const handleGoogleLogin = async () => {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: "com.practice.app://auth-callback",
        skipBrowserRedirect: true,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });

    console.log("data:", JSON.stringify(data));
    console.log("error:", JSON.stringify(error));

    if (data?.url) {
      const { Browser } = await import("@capacitor/browser");
      await Browser.open({ url: data.url });
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const handlePushSetup = async () => {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const permission = await PushNotifications.requestPermissions();
    console.log("permission:", JSON.stringify(permission));

    if (permission.receive === "granted") {
      await PushNotifications.register();
      alert("プッシュ通知の設定完了");
    } else {
      alert("通知の権限が拒否されました");
    }
  };

  const handleExternalLink = async () => {
    const { Browser } = await import("@capacitor/browser");
    await Browser.addListener("browserFinished", async () => {
      console.log("Browser closed");
      alert("ブラウザが閉じられました（決済完了の検知タイミング）");
      await Browser.removeAllListeners();
    });
    await Browser.open({ url: "https://example.com" });
  };

  return (
    <main style={{ padding: 40 }}>
      {session ? (
        <>
          <p>ログイン済み: {session.user.email}</p>
          <button onClick={handleLogout}>ログアウト</button>
        </>
      ) : (
        <button onClick={handleGoogleLogin}>Google でログイン</button>
      )}
      <br /><br />
      <button onClick={handleExternalLink}>
        外部リンクを開く（Stripe 相当）
      </button>
      <br /><br />
      <button onClick={handlePushSetup}>
        プッシュ通知の権限をリクエスト
      </button>
    </main>
  );
}