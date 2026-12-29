# Guest registrations are added up to the guest count, not created up front

A booking used to be created with one pending guest registration for each extra guest, and each submission through the guest link filled the next pending one. With the lead guest stored on its own (ADR 0003), those pending registrations were only placeholders: they held no name and nothing else. Every writer still had to pick one. Two guests submitting at once could pick the same registration, and so could a guest and a coordinator filling one in for someone. The loser had to retry or got a conflict for a race it couldn't see.

An extra guest's registration now exists only once it is submitted. A submission adds a registration to the booking, whoever makes it: a guest through the guest link, the coordinator, or the host. The guest count stays what the host enters and caps the registrations: a booking holds at most the lead guest plus guest count minus one others. At the cap the booking is full, and no one can add another until the host raises the guest count or a registration is released. The guests still to register are a number, not records.

Release removes a registration, discarding its details unseen, and frees its place. The guest submits again and gets a new registration, at the end of the list. Corrections change an existing registration as before. Reducing the guest count below the registrations already added is refused. The host releases registrations first, so discarding someone's details is always that one explicit action, never a side effect of editing the booking.

The lead guest's registration is unchanged. It exists from the booking's creation with the name the host entered, and it is pending until someone fills it in.

This supersedes part of two earlier decisions:

- **ADR 0002, "each submission through the link fills the next pending guest registration".** Each submission now adds a registration, up to the same limit. The host keeps control of the head count, and the guest link still can't add guests beyond it.
- **ADR 0003, "reducing the guest count chooses among the extra guests only".** Reducing it no longer chooses anything: it can't go below the registrations already added.

## Considered Options

- **Keeping pending registrations created with the booking.** Rejected: every submission had to pick a registration first, which made concurrent submissions race for the same one and needed a retry loop, and a coordinator filling one in could lose it to a guest.
- **Appending without a limit, growing the guest count (rejected in ADR 0002).** Still rejected: anyone holding the link could add guests without limit. Adding up to the guest count keeps the host in control of the head count, which was the reason for that rejection.
- **Letting the host choose which registrations to keep when reducing the guest count.** Rejected: it discards guests' details as a side effect of a booking edit. Release already does this explicitly.
