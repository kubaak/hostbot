# Resend email templates

Source of truth for templates stored in Resend. Edit them here, then push them with the `resend` CLI. Changes made in the Resend dashboard get lost the next time someone pushes from here.

The app doesn't send by template yet. `GuestRegistrationNotifier` still builds inline HTML. Pushing updates a draft, so it doesn't change live email. Publishing does, once the app sends by alias.

## guest-registration-notification

The guest registration notification: the email a host gets when a guest submits or corrects their guest registration. It carries no guest personal data, so keep it that way.

| Variable             | Type   | Value                                                      |
| -------------------- | ------ | ---------------------------------------------------------- |
| `ACTION`             | string | `submitted` or `corrected`                                 |
| `GUEST_POSITION`     | number | 1-based position of the guest's slot in the booking        |
| `GUEST_COUNT`        | number | Number of guest registrations in the booking               |
| `SUBMITTED_COUNT`    | number | Number of them that are submitted, after this write        |
| `ACCOMMODATION_NAME` | string | The booking's accommodation name snapshot                  |
| `CHECK_IN`           | string | `YYYY-MM-DD`                                               |
| `CHECK_OUT`          | string | `YYYY-MM-DD`                                               |
| `BOOKING_URL`        | string | `${PUBLIC_WEB_URL}/app/bookings/{bookingId}`               |

No variable has a fallback, so a send that omits one fails with a 422 rather than sending a broken email.

Push to Resend (updates the draft; run from the repo root):

```bash
resend templates update guest-registration-notification -q \
  --subject "Guest registration {{{ACTION}}} for {{{ACCOMMODATION_NAME}}}, {{{CHECK_IN}}}–{{{CHECK_OUT}}}" \
  --html-file emails/guest-registration-notification.html \
  --text-file emails/guest-registration-notification.txt \
  --var ACTION:string GUEST_POSITION:number GUEST_COUNT:number SUBMITTED_COUNT:number \
        ACCOMMODATION_NAME:string CHECK_IN:string CHECK_OUT:string BOOKING_URL:string
```

The subject lives only in that command, so update it there when you change it.
