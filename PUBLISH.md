# Publishing a new version of the desktop app

Staff install the app once from `https://<server>:8443/download`. After that, every installed app checks the server at start and every 2 hours. It downloads a newer version in the background and then asks: **"Version x.y.z is ready – Restart now / Later"**. "Later" installs it when the app is closed. Work is saved before the restart.

Build on a **Windows PC**:

- Node.js 22.13+ (Node 24 LTS recommended);
- git checkout of this repository.

## Every release

```bat
cd desktop
npm ci                                  & rem first time, or after dependencies changed
```

1. **Version**: raise `"version"` in `desktop/package.json`, e.g. `1.0.0` → `1.0.1`. The updater compares versions; a build with the same number is never offered.
2. **config.json**: `desktop/config.json` must exist, with the company values:
   ```json
   { "serverUrl": "https://boq.hansagreen.local:8443", "tenantId": "<tenant id>", "clientId": "<client id>" }
   ```
   It contains only identifiers, not secrets. It is not in git (`.gitignore`).
3. **Build**:
   ```bat
   npm run dist
   ```
   Output in `desktop\dist\`:
   - `Hansagreen-BOQ-Analyzer-Setup-1.0.1.exe`: the installer;
   - `Hansagreen-BOQ-Analyzer-Setup-1.0.1.exe.blockmap`: lets the updater fetch only the changed parts;
   - `latest.yml`: version, file name, size and SHA-512 checksum.
4. **Test** the installer on one PC: install it, sign in, open a project.
5. **Copy to the server's updates folder** (default `C:\HansagreenBOQ\server\data\updates\`). Copy the `.exe` and `.blockmap` **first** and `latest.yml` **last**, so no app sees the new version before its files are complete:
   ```bat
   copy dist\Hansagreen-BOQ-Analyzer-Setup-1.0.1.exe*  \\boq-server\C$\HansagreenBOQ\server\data\updates\
   copy dist\latest.yml                                \\boq-server\C$\HansagreenBOQ\server\data\updates\
   ```
   No server restart is needed. Older `.exe` files can be deleted after a few weeks.

That's all:

- `https://<server>:8443/download` now hands out the new installer under the name **Hansagreen BOQ Analyzer Setup.exe**;
- every running app sees the update within 2 hours, and at its next start;
- the in-app banner and the "Restart now / Later" dialog appear by themselves.

## Notes

- **Code signing (recommended):** without a code-signing certificate, Windows SmartScreen shows "Windows protected your PC" on first install ("More info → Run anyway"). Updates after that are not affected. With a certificate, set `CSC_LINK` (path to the .pfx) and `CSC_KEY_PASSWORD` as environment variables on the build PC before `npm run dist`. Never commit them.
- **Install type:** one-click, per-user install into `%LOCALAPPDATA%\Programs\Hansagreen BOQ Analyzer`, with Start-menu and desktop shortcuts. It needs no admin rights, so updates install silently. For a per-machine install via Intune/SCCM, set `"perMachine": true` in `desktop/package.json → build.nsis`.
- **Where the app keeps its data:** `%APPDATA%\Hansagreen BOQ Analyzer\` holds the sign-in cache (encrypted with Windows DPAPI), the offline copy of the register, master data downloaded from the server, and an optional `config.json` override. Uninstalling keeps this folder.
- **Building on Linux/macOS** needs Wine for the last step (the uninstaller). A Windows PC is simpler.
- **Rolling back:** check out the previous code, give it a **higher** version number, build and publish it as above. The updater never installs a lower version.

## Master data (catalogue, quote history, gallery, web spec)

These need **no app release**. The master account opens **Admin → Publish new data.json** (or another file) in the app. The server checks it, keeps a version history, and every open app gets a banner: "Master data updated – Reload now".
