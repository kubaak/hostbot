# One shared guest link per booking

Handing out one guest link per guest registration made the coordinator generate and send as many links as there were guests. A booking now has one guest link, which every guest of the booking opens. It replaces the per-registration links outright: links issued before the change stop working.

The number of guest registrations stays fixed by the booking's guest count. Opening the link claims nothing; each submission through the link fills the next pending guest registration. When none is pending, the booking is full and the submission is refused, so the host stays in control of the head count. One person can submit several registrations (a parent registering children).

A submission is write-once for the guest: the guest can't read it back or correct it, not even in the browser that submitted it. To fix a mistake, the host or the coordinator releases the registration, returning it to pending and discarding its details unseen, and the guest submits again; the host can also correct it directly. With no read-back, nobody holding the link can ever see guest-written details, and there's no per-browser guest state to keep, scope or expire.

This supersedes two parts of ADR 0001:

- **"No guest link shows guest-written details."** Still true, and now without exception: the guest link only submits.
- **"The coordinator sees nothing of a guest-written registration."** With one link, the coordinator can no longer tell from per-registration links who has registered. The coordinator now sees the surname and given names of every submitted registration, but no other guest-written details. Replacement works as before.

A shared link lets the same person register twice, or a stranger holding the link fill a slot. Two safeguards follow. A document (citizenship plus document number, ignoring case, spaces and dashes) can be registered only once per booking, whoever writes it; this also turns a retried submission whose first response was lost into a duplicate-document refusal rather than a second registration. The host and the coordinator can release a registration back to pending.

Generating a new guest link, or revoking it, stops new submissions through the old link. Registrations already submitted are unaffected.

## Considered Options

- **Keeping per-registration links alongside the shared link.** Rejected: two ways to reach a registration doubles the rules for little gain, since the host and coordinator can fill in a registration for a guest who can't use the link.
- **Appending a guest registration per session, growing the guest count.** Rejected: the host would lose control of the head count, and anyone holding the link could add guests without limit.
- **Claiming a registration when the link is opened.** Rejected: guests who only look at the page would use up registrations.
- **Guest sessions that claim their submissions and can read back and correct them.** Tried first, then removed: it needed a second per-browser credential, a claim on every registration that every writer had to respect, and its own concurrency rules, all to save a release-and-resubmit round trip for a rare mistake. It was also the one path by which a link holder could see guest-written details.
- **Showing the coordinator nothing of guest-written registrations.** Rejected: without names, the coordinator can't see who is still missing, which is the reason to have a coordinator.
