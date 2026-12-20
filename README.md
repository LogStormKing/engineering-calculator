# Engineering Calculator

A scientific / engineering calculator at the level of a classic natural-display school calculator,
with two ways to use it:

- **Keypad** — physical-calculator layout: SHIFT / ALPHA, MODE (COMP, CMPLX, STAT, BASE-N, EQN,
  MATRIX, TABLE, VECTOR), SETUP, MathIO / LineIO, CALC, SOLVE, ∫, d/dx, Σ, STO / RCL, CONST, CONV …
- **Typed** — write expressions on one line with an editable history.

Features that a pocket calculator does **not** have (graphing, symbolic algebra with worked steps,
the formula book) are marked **EXTRA** in violet, so you know not to look for them on your exam calculator.

Everything runs locally: no account, no network, works offline.

## Download

From the [Releases](../../releases) page:

| Platform | File | How to install |
|---|---|---|
| Windows | `…_x64-setup.exe` | Run it. No admin rights needed. |
| Android | `….apk` | Open it on the phone; allow "install unknown apps" once. |
| Web, iPhone, any device | web link | Open it, then **Add to Home Screen** — it works offline. |

## Development

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # engine, modes and editor tests
npm run build      # web version in dist/
```

### Windows app (Tauri)

Needs [Rust](https://rustup.rs) and the Visual Studio C++ build tools (see the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)).

```sh
npm run tauri dev   # desktop window with live reload
npm run build:exe   # installer in src-tauri/target/release/bundle/
```

### Android app (Capacitor)

Needs Android Studio (its JDK and the Android SDK).

```sh
npm run build:apk   # android/app/build/outputs/apk/debug/app-debug.apk
npm run open:android
```

### Releases

Push a tag like `v0.1.0`: the **Release** workflow builds the Windows installer and the APK and
attaches them to a draft release. The **Web version** workflow publishes `dist/` to GitHub Pages on
every push to `main` (enable Pages → Source: GitHub Actions once).

The APK is signed with a permanent key, read from the repository secrets `ANDROID_KEYSTORE_BASE64`,
`ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS`. Keep a backup of that key: without it,
installed apps can no longer be updated.

Icons are drawn by `scripts/make-icons.py`; regenerate everything with `npm run icons`.
