# Conversation translation / 会话翻译

Open **Settings → Translation** (Portuguese: **Configurações → Tradução**). Translation is off by default. Select a provider, enter credentials, choose separate incoming and outgoing target languages, enable translation, then click **Save translation**. This section saves independently of the general Save button. Controls update within five seconds, including in already-open accounts.

打开 **设置 → Translation / Tradução**，选择引擎、输入凭据，分别设置接收与发送的目标语言，开启翻译，点击 **Save translation**。语言示例：`zh` 中文、`en` 英文、`ja` 日文、`ko` 韩文、`es` 西班牙文。源语言自动识别，支持的语言以各供应商 API 为准。

| Engine | Credentials | HTTPS destination |
| --- | --- | --- |
| DeepL API Free | API key for the Free API | `api-free.deepl.com` |
| DeepL API Pro | API key for the Pro API | `api.deepl.com` |
| Volcengine / 火山翻译 | Access Key ID + Secret Access Key with TranslateText permission; activate text translation in `cn-north-1` | `translate.volcengineapi.com` |

DeepL subscriptions for the website translator are distinct from API subscriptions. Volcengine requests use the `TranslateText` action, `2020-06-01` API version, `translate` service, and V4 HMAC-SHA256 signing. Endpoints are fixed to the official providers; arbitrary URLs are not accepted. Ensure the clock is accurate for signed requests.

## Receiving and composing

- Chat history: hover over a received or sent text message to reveal **Translate → language**. Keyboard focus also reveals the button. Both use the incoming translation language for reading. Scroll up to load older messages. The original remains above the translation. Media and voice recordings are not translated.
- Outgoing messages: write a draft to reveal the compact translation button above the composer. You can edit the preview, expand **Original draft** to compare, or press Escape to close it. **Use in composer** replaces the draft for you to review and send yourself. **Copy translation** is also available.
- Changing chats or editing the original draft while a request is pending prevents applying its stale result. Provider errors, timeouts and quota failures leave the original message/draft intact. Requests are limited to 5,000 Unicode characters and four concurrent requests per app process, with a 25-second deadline.
- Translation is manual, in both directions. Enabling it does not automatically upload incoming messages or drafts. The selected text is disclosed to the chosen external provider when you click Translate and may incur API charges. There is no persistent translation cache.

## Credential storage

API credentials stay in Rust and are never returned to the WhatsApp page, included in injected scripts, or exposed by the settings read command. The local settings page receives only configured/not configured indicators. Blank credential inputs keep saved credentials; **Clear credentials**, followed by **Save translation**, removes all saved provider keys.

`translation.json` is stored separately in the app configuration directory, excluded from preference backup/export. It is **not encrypted**; Unix files are created with owner-only permissions (`0600`). On Windows the file inherits the configuration directory ACL. Protect the local profile and remove the credentials before sharing a machine snapshot. App lock gates settings access and translation commands but does not encrypt this file.

In this Cloud environment, source `/workspace/.setup/env.sh` before build/tests. Configuration lives below `/workspace/.whatrust/config`. Do not paste real credentials into chat, tests or source control. Add the required provider destinations to the Cloud network policy before a live test, as well as WhatsApp's web/assets destinations for the app itself.

## Validation

```sh
cd src-tauri
cargo fmt --check
cargo clippy --locked -- -D warnings
cargo test --locked
cargo build --locked
cd ..
node --test src-tauri/resources/translation.test.mjs settings-ui/translation.test.mjs
node settings-ui/i18n.test.mjs
# Optional: requires Playwright resolvable by Node and Chromium.
node tests/translation-browser.cjs
```

Rust tests cover provider response parsing, credential redaction, configuration validation, DeepL endpoint/payload selection and a deterministic V4 signature fixture calculated independently with Python's hmac/hashlib. The existing ACL suite verifies that only the WhatsApp origin reaches translation commands and only local settings reaches configuration commands. Browser integration uses synthetic conversations and mocked provider results to exercise translation clicks, Unicode/text escaping, editable previews, insertion, stale chat rejection, quota errors and disabling translation.

Real provider calls need your valid API credentials. Automated checks use fixtures and do not establish live account permissions, quota, translation quality, or compatibility with every WhatsApp DOM/editor release. Linux is the locally validated platform; Windows/macOS remain covered by the repository's CI workflow.

## macOS installers

`.github/workflows/macos-installers.yml` automatically builds an Apple Silicon `.dmg` installer when app changes are pushed to `master` or `codex/**`. It can also be run manually from GitHub Actions. Download `whatRust-macOS-Apple-Silicon` from the completed run's Artifacts section (14-day retention). The installer is built natively on the pinned `macos-15` ARM64 runner; no Intel runner or Intel installer is used. ARM64 hosted capacity constraints can still delay the job. Each artifact contains a DMG and `SHA256SUMS.txt`; the job verifies the disk image with `hdiutil verify` before upload. This workflow creates build artifacts without publishing a GitHub release.

These builds do not include an Apple Developer signing identity or notarization credentials. macOS may require you to allow opening an unsigned app in System Settings → Privacy & Security. For distribution with normal Gatekeeper trust, configure Apple signing/notarization credentials separately.

### Finding the settings on macOS

Use whatRust's own Settings window: the macOS application menu **whatRust → Settings…** (**Configurações…**) or **⌘,** opens it. The tray icon has a separate context menu, also with Settings. WhatsApp Web's in-page settings do not contain whatRust preferences. Older translation builds lack the application-menu entry; use the Terminal command below or the tray's context menu until you install the updated build. **Translation / Tradução** is between **Network / Rede** and **Shortcuts / Atalhos**. In a narrow window the sidebar shows icons; the translation icon is the language/translation symbol and its tooltip identifies it. You can widen the window to show labels. To open this settings window directly from Terminal:

```sh
/Applications/whatRust.app/Contents/MacOS/whatrust --settings
```

The settings window now opens at a wider default size; the sidebar can scroll in short windows. Compact navigation can be regression-tested with `node tests/settings-navigation-browser.cjs` (Playwright + Chromium).

## macOS typography

WhatsApp account views use the macOS system font stack (`-apple-system`, BlinkMacSystemFont, system-ui), with system fallback for Chinese and emoji. The chat list uses 14 px semibold names, 13 px previews, and 12 px timestamps at default zoom. The message pane keeps its own text sizing. The site's font tokens are overridden without replacing code/monospace runs or icon fonts; dynamic chat rows inherit the same CSS. Settings and the lock screen also prioritize the system font stack.

In a wide window, the chat list starts at 360 px. Drag the divider to change its width, double-click to reset, or focus it and use the arrow keys. The app remembers your chosen width. Narrow windows keep WhatsApp's responsive layout.

Optional browser regression: `node tests/native-font-browser.cjs`. It checks scoped typography and sidebar resizing.

### Chat history translation control not visible

Open a specific conversation and hover over a **received or sent text message** to see **Translate → target language**. This is not an item in WhatsApp's context menu or the conversation list. The **Translate draft** button appears above the composer after entering a draft. Keys are used only after clicking a translation control.

The history adapter recognizes message containers directly, including group layouts without direction classes or prefixed IDs. It also supports legacy layouts, excludes quoted text, timestamps and system notices, preserves line breaks and emoji, and updates controls after message edits. Optional regression: `node tests/translation-message-layouts.cjs`.
