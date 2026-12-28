# Gmail API for staff email (optional)

Render's free web service blocks SMTP ports. The staff sender uses the Gmail
HTTPS API, not SMTP. The existing Chief Security bootstrap, sign-in code and
account recovery continue to use Resend. Leave the existing Resend settings,
database credentials, encryption key and Chief Security settings unchanged.

## Authorize a dedicated Gmail sender

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) as the
   intended Gmail sender, create or select a project and enable the Gmail API.
2. In Google Auth Platform, configure consent for your application. For a
   personal Gmail account the audience is External; while testing, add only the
   sender as a test user. Add the send-only scope
   `https://www.googleapis.com/auth/gmail.send`. Do not grant Gmail read or
   full-mailbox access. An External app in Testing normally receives refresh
   tokens that expire in seven days; before relying on it for persistent
   operational email, meet Google's applicable publishing/verification
   requirements and move to Production. Do not bypass Google's consent warnings.
3. Create an OAuth client of type Web application with the authorized redirect
   URI `https://developers.google.com/oauthplayground`. In the
   [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground),
   open Configuration, choose server-side/offline access and **Use your own
   OAuth credentials**. Enter the client ID and secret in that trusted Google
   page, authorize only the gmail.send scope as the sender, then exchange the
   authorization code for tokens. Keep the refresh token private. Playground
   default credentials have a short token lifetime, so use your own client.
4. After the Gmail-capable code is deployed, enter these five settings in the
   existing Render service's Environment screen. Save the secret values
   directly there; never paste them into chat, GitHub, logs or screenshots.

   | Environment variable | Value |
   | --- | --- |
   | STAFF_EMAIL_PROVIDER | gmail |
   | STAFF_GMAIL_SENDER | Your authorized Gmail address |
   | STAFF_GMAIL_CLIENT_ID | OAuth client ID |
   | STAFF_GMAIL_CLIENT_SECRET | OAuth client secret |
   | STAFF_GMAIL_REFRESH_TOKEN | OAuth refresh token |

5. Redeploy, sign in as Chief Security and open Security team. Confirm both
   email services show configured. Click **Send test email**, then check the
   configured Gmail inbox (and Sent/spam) for the test. Configuration status
   and API acceptance alone do not prove delivery. After confirmed receipt,
   invite staff to their distinct email addresses. Invitation subjects and message bodies identify the staff name, assigned role and (in the body) sign-in email. Have them choose their
   own passwords using the time-limited links. Verify each role and assign
   the Security Officer to the proper guard, gate and duty shift.

If authorization expires or fails, staff email fails closed with a generic
error and account tokens from failed sends are removed. Reauthorize the sender
and update its Render refresh token. Do not replace or delete Chief Resend
credentials. The optional provider defaults to Resend when unset; setting
`STAFF_EMAIL_PROVIDER=gmail` intentionally prevents staff mail from silently
falling back to Resend.

For demonstration, Gmail plus-addresses may route three separate staff login
accounts to one controlled test inbox. This is not a safe long-term production
arrangement: use independently controlled email inboxes for operational staff
before using real visitor or vehicle data.

Sources: [Gmail send API](https://developers.google.com/workspace/gmail/api/guides/sending),
[OAuth token lifecycle](https://developers.google.com/identity/protocols/oauth2#expiration),
[Render outbound limits](https://render.com/docs/outbound-connections).
