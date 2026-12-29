# Sending portal e-mail from Outlook (Microsoft 365)

For the firm's Microsoft 365 administrator, and whoever looks after the portal's settings. Once this is done, every message (reminders, review alerts, invitations, password resets and sign-in links) comes from one firm mailbox.

The portal signs in to Microsoft as an application, through Microsoft Graph. It never holds a mailbox password. No paid Azure subscription is needed.

## 1. Create the mailbox

Microsoft 365 admin center > Teams & groups > Shared mailboxes > Add. Example: **Kreston Pedabo Bridge**, `bridge@pedabo.net`. The mailbox's display name is what clients see. A shared mailbox needs no licence for sending. If the same account will also hold client documents in OneDrive, make it a licensed user instead.

## 2. Register the portal

Microsoft Entra admin center > App registrations > New registration.

1. Name: `Kreston Pedabo Bridge`. Accounts in this organisation only. No redirect URI.
2. From the Overview page, copy the **Application (client) ID** and the **Directory (tenant) ID**.
3. Certificates & secrets > New client secret. Choose 12 or 24 months. Copy the **Value** at once (it is shown only once) and note the expiry date.

**Do not add Mail.Send under API permissions.** Granted there, it covers every mailbox in the firm. Step 3 grants it for one mailbox only.

## 3. Allow it to send from that one mailbox

In PowerShell, signed in as an Exchange administrator who is in the Organization Management role group:

```powershell
Install-Module ExchangeOnlineManagement   # first time only
Connect-ExchangeOnline

# Both IDs come from Entra > Enterprise applications > Kreston Pedabo Bridge.
# The Object ID on the App registrations page is a different number and will not work.
New-ServicePrincipal -AppId "APPLICATION_ID" -ObjectId "OBJECT_ID" -DisplayName "Kreston Pedabo Bridge"

New-ManagementScope -Name "Bridge mailbox" -RecipientRestrictionFilter "EmailAddresses -eq 'bridge@pedabo.net'"

New-ManagementRoleAssignment -App "OBJECT_ID" -Role "Application Mail.Send" -CustomResourceScope "Bridge mailbox"

# Check: InScope should be True for the first, False for the second
Test-ServicePrincipalAuthorization -Identity "OBJECT_ID" -Resource "bridge@pedabo.net" | Format-Table
Test-ServicePrincipalAuthorization -Identity "OBJECT_ID" -Resource "someone.else@pedabo.net" | Format-Table
```

A new permission can take from 30 minutes to 2 hours to work.

## 4. Give the portal its settings

Set these where the portal runs (Netlify environment variables now, the server's settings file on MochaHost later), then redeploy or restart. Send the secret through a password manager, never by e-mail or chat.

| Setting | Value |
|---|---|
| `EMAIL_PROVIDER` | `microsoft` |
| `MS_TENANT_ID` | Directory (tenant) ID |
| `MS_CLIENT_ID` | Application (client) ID |
| `MS_CLIENT_SECRET` | The secret's value |
| `MS_CLIENT_SECRET_EXPIRES` | Its expiry date, for example `2028-12-31` |
| `MS_MAIL_SENDER` | `bridge@pedabo.net` |
| `EMAIL_REPLY_TO` | Optional: where replies should go |

Then open **Settings > Notifications** as Super admin and press **Send me a test e-mail**. If something is wrong, the message says what to correct.

## 5. Send invitations and password resets the same way

Supabase sends these by itself until this step is done.

1. Supabase > Authentication > Hooks > Add hook > **Send Email**, type HTTPS.
2. URL: `https://YOUR-PORTAL-ADDRESS/api/auth/email`
3. Generate the secret, copy it into the portal's settings as `SEND_EMAIL_HOOK_SECRET` and redeploy or restart. **Turn the hook on only after that**, because with the hook on and the secret missing, no sign-in e-mail goes out.
4. Settings > Notifications should now show "Invitations and resets: Sent by the portal". Use "Forgot password" with your own address to test.
5. Check Authentication > Rate Limits before inviting many people at once.

To go back, turn the hook off. Supabase then sends these messages again.

## 6. Help the messages arrive

Turn on **DKIM** for pedabo.net (Microsoft Defender > Email authentication settings) and check that the domain's SPF record includes `spf.protection.outlook.com`.

## Good to know

- **Limits.** Microsoft allows one mailbox 30 messages a minute and 10,000 recipients a day. The portal waits and tries again when Microsoft asks it to.
- **Copies.** Reminders and alerts are kept in the mailbox's Sent Items. Sign-in links, invitations and resets are not, so nobody with access to the mailbox can use them.
- **Links ask for one click.** Outlook's Safe Links and similar scanners open links on their own, which would use up a one-time link. E-mailed links therefore open a page with a button.
- **The secret expires.** Settings > Notifications warns from 45 days before the date in `MS_CLIENT_SECRET_EXPIRES`. Create a new secret, replace the value, then delete the old one.
