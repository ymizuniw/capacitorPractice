## Google OAuth 実装レポート

---

### 最終的な構成

```
Next.js (静的エクスポート) + Capacitor + Supabase Auth
カスタムURLスキーム: com.practice.app://auth-callback
```

---

### 踏んだ手順

#### Phase 1: 環境構築

**1. プロジェクト作成**
```bash
npx create-next-app@latest capacitor-practice
```

**2. `cap init` を誤ったディレクトリで実行**
- `capacitor-practice/` ではなく `Develop/`（親ディレクトリ）で実行してしまった
- `Develop/` 直下に `package.json`, `node_modules`, `capacitor.config.json` が生成された
- 手動で削除して `capacitor-practice/` 内で再実行

**3. `@capacitor/cli` がローカルに未インストール**
```
npm error could not determine executable to run
```
- `npm install @capacitor/core @capacitor/cli` で解決

**4. `cap init` の `webDir` 設定**
- デフォルトで `www` と聞かれるが Next.js は `out` が正しい
- `out` と入力して設定

**5. `next.config.ts` に静的エクスポート設定を追加**
```ts
output: "export",
trailingSlash: true,
```

---

#### Phase 2: Supabase + Google OAuth 設定

**6. Supabase プロジェクト作成**
- プロジェクト名にハイフン (`capacitor-practice`) が使えなかった
- `capacitorpractice` などに変更して作成

**7. Google Cloud Console で OAuth クライアント作成**
- OAuth 同意画面 → 認証情報 → OAuth クライアント ID の順に作成
- `承認済みのリダイレクト URI` に Supabase の Callback URL を設定
  ```
  https://xxxxxxxxxx.supabase.co/auth/v1/callback
  ```

**8. Supabase に Google の認証情報を登録**
- `Authentication > Providers > Google` に Client ID と Client Secret を入力

**9. Redirect URLs に カスタムスキームを追加**
- `Authentication > URL Configuration > Redirect URLs`
  ```
  com.practice.app://auth-callback
  ```

---

#### Phase 3: iOS 設定

**10. Info.plist にカスタムURLスキームを登録**

Xcode の GUI から編集しようとしたが `URL Types` セクションが見つからなかった。VSCode で直接編集：

```xml
<key>CFBundleURLTypes</key>
<array>
  <dict>
    <key>CFBundleURLName</key>
    <string>com.practice.app</string>
    <key>CFBundleURLSchemes</key>
    <array>
      <string>com.practice.app</string>
    </array>
  </dict>
</array>
```

---

#### Phase 4: コード実装とデバッグ

**11. 最初の実装（失敗）**

```tsx
const handleGoogleLogin = async () => {
  await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: "com.practice.app://auth-callback",
      skipBrowserRedirect: true,
    },
  });
};
```

**エラー: `Safari cannot access the server`**
- `Browser.open()` を呼んでいなかったため、外部 Safari が開いてしまった
- `data.url` を取得して `Browser.open()` に渡す実装に修正

**12. 2回目の実装（失敗）**

`Browser.open()` を追加したが今度は：
```
"Search or enter website name"
```
が表示された。シミュレーターで `@capacitor/browser` が正しく動作していない疑いがあったが、Xcode コンソールで確認すると：

```
TO JS {"url":"com.practice.app://auth-callback#access_token=eyJ..."}
```

**判明した問題:**
- `data.url` が Google の認証画面への URL ではなく、すでに `com.practice.app://auth-callback#access_token=...` になっていた
- つまり Supabase が implicit flow でトークンを直接返していた
- `code=` 形式（PKCE）ではなく `#access_token=` 形式（implicit）で返ってきていた
- `appUrlOpen` のハンドリングが `code=` しか対応していなかったため、セッション確立に失敗していた

**13. 最終実装（成功）**

`appUrlOpen` を `#access_token=` 形式にも対応させた：

```tsx
App.addListener("appUrlOpen", async ({ url }) => {
  if (url.startsWith("com.practice.app://auth-callback")) {
    // access_token 形式（implicit flow）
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
        await Browser.close();
        return;
      }
    }
    // code 形式（PKCE flow）のフォールバック
    const code = new URL(url.replace("com.practice.app://", "https://dummy.com/")).searchParams.get("code");
    if (code) {
      await supabase.auth.exchangeCodeForSession(code);
      await Browser.close();
    }
  }
});
```

---

### エラー一覧

| # | エラー | 原因 | 解決 |
|---|---|---|---|
| 1 | `cap init` が親ディレクトリに実行された | ディレクトリを間違えた | ファイルを削除して正しいディレクトリで再実行 |
| 2 | `could not determine executable to run` | `@capacitor/cli` 未インストール | `npm install @capacitor/cli` |
| 3 | Supabase プロジェクト名にハイフン不可 | Supabase の制約 | ハイフンなしの名前に変更 |
| 4 | `Safari cannot access the server` | `Browser.open()` を呼んでいなかった | `data.url` を `Browser.open()` に渡すよう修正 |
| 5 | `Search or enter website name` | `data.url` がすでにコールバックURLだった | implicit flow と判断してログ確認 |
| 6 | セッションが確立されない | `#access_token=` 形式に未対応 | `setSession()` を使う実装に変更 |

---

### 学べた概念

- `CFBundleURLTypes` の役割と設定方法
- `skipBrowserRedirect: true` の意味（Supabase に自動リダイレクトさせない）
- `Browser.open()` = SFSafariViewController を開く
- `appUrlOpen` イベントでカスタムURLスキームを受け取る仕組み
- PKCE flow（`code=`）と implicit flow（`#access_token=`）の違い
- `exchangeCodeForSession()` vs `setSession()` の使い分け

