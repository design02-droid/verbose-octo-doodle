# Microsoft sign-in (Entra ID) – setup for IT

The desktop app signs people in with their company Microsoft account. The company server checks every request against that sign-in. You need **one app registration**, which serves both the desktop app and the server. No client secret is needed: the desktop app is a "public client" and uses PKCE.

Time needed: about 10 minutes. You need the Application Administrator role (or higher) in Entra ID.

## 1. Create the app registration

1. Open the Microsoft Entra admin center → **App registrations** → **New registration**.
2. **Name:** `Hansagreen BOQ Analyzer`.
3. **Supported account types:** *Accounts in this organizational directory only (single tenant)*.
4. **Redirect URI:** platform **Public client/native (mobile & desktop)**, value `http://localhost`.
   (The app opens the system browser for sign-in and receives the answer on a random local port. Microsoft allows any port for `http://localhost`.)
5. Click **Register**.

On the **Overview** page, note:

- **Application (client) ID** → `clientId`
- **Directory (tenant) ID** → `tenantId`

## 2. Expose the API that the server checks

1. **Expose an API** → **Application ID URI** → **Add** → accept `api://<clientId>` → **Save**.
2. **Add a scope**:
   - Scope name: `access_as_user`
   - Who can consent: **Admins only**
   - Admin consent display name: `Use the Hansagreen BOQ server`
   - Admin consent description: `Lets the BOQ Analyzer desktop app call the company BOQ server as the signed-in user.`
   - State: **Enabled** → **Add scope**.

## 3. Token version

**Manifest** → set `"requestedAccessTokenVersion": 2` (shown as `accessTokenAcceptedVersion` in older manifests) → **Save**.
The server accepts v1 and v2 tokens, but v2 is the recommended setting.

## 4. Permissions and consent

1. **API permissions** → **Add a permission** → **My APIs** → *Hansagreen BOQ Analyzer* → **Delegated** → tick `access_as_user` → **Add permissions**.
2. Make sure **Microsoft Graph → User.Read (Delegated)** is listed. It is added by default.
3. Click **Grant admin consent for <your company>** → **Yes**. Both rows should show a green tick.

Then nobody sees a consent prompt at first sign-in.

## 5. Allow public client flows

**Authentication** → **Advanced settings** → **Allow public client flows** → **Yes** → **Save**.

## 6. Optional: limit who can sign in

To let only some staff use the app: **Enterprise applications** → *Hansagreen BOQ Analyzer* → **Properties** → **Assignment required? = Yes**. Then add the users or a group under **Users and groups**.

The server also refuses any account whose email is not in `allowedEmailDomains` (for example `["hansagreen.com"]`).

## 7. Where the IDs go

| File | Keys |
|---|---|
| `desktop/config.json` (built into the installer, next to the app) | `serverUrl`, `tenantId`, `clientId` |
| `server/server.config.json` (on the server only) | `tenantId`, `clientId`, `masterEmails`, `allowedEmailDomains` |

`tenantId` and `clientId` are identifiers, not secrets. **No secret, password or API key is ever stored in the desktop app or in git.** The Anthropic key lives only on the server (see SETUP_SERVER.md).

## What the server checks on every request and every live connection

- The token is signed by Microsoft (keys fetched from the tenant's JWKS endpoint).
- The issuer is your tenant (`tid` must match `tenantId`).
- The audience is `api://<clientId>` or `<clientId>`.
- The scope contains `access_as_user`.
- The token has not expired.
- The email domain is allowed (if `allowedEmailDomains` is set).

**Master account:** an account may change the DATABOOK/catalogue, datasheets, rules and platform settings only if its email is in `masterEmails` in the server config. The server enforces this on every write, whatever the app shows.

## Troubleshooting

| Message | Cause |
|---|---|
| AADSTS50011 (redirect URI mismatch) | The `http://localhost` redirect is missing, or was added under *Web* instead of *Mobile and desktop applications*. |
| AADSTS65001 (consent required) | Admin consent was not granted (step 4). |
| AADSTS7000218 (client secret required) | *Allow public client flows* is off (step 5). |
| App says "session expired" right after signing in | The server's `tenantId`/`clientId` differ from the app's `config.json`, or `access_as_user` is missing. |
