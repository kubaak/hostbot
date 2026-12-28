# The lead guest is the coordinator, outside the guest link

Every booking now names a lead guest, whose first and last name the host enters when creating the booking. The lead guest is the person the host sends the coordinator link to, so the coordinator is one of the booking's guests rather than someone apart from them.

The lead guest's registration is stored on its own beside the guest registrations, not as the first of them. The booking's guest count includes it: a booking for four has the lead guest and three extra guest registrations, and a booking for one has no extra guests at all. The lead guest can't be removed. Reducing the guest count chooses among the extra guests only.

The lead guest's names are required from creation, and its other details stay empty until someone fills them in. Only the host and the coordinator write it, through routes of its own. Both can fill it in, correct it and rename it, but neither can release it. Release exists so a guest can submit again through the guest link after a mistake, and no guest submits the lead guest's registration. A correction fixes it directly. The guest link never reaches it: each submission through the link fills the next pending extra guest, and a booking whose only pending registration is the lead guest's is full for the guest link.

This narrows two earlier decisions:

- **ADR 0001, hiding guest-written details from the coordinator.** No guest ever writes the lead guest's registration, so the rule never applies to it. The coordinator sees its details in full, and there's no replacement.
- **ADR 0002, one guest link filling the guest registrations.** The guest link fills extra guests only. A guest count of one means the guest link can't add anyone.

The rule that a document is registered at most once per booking covers the lead guest too, for every writer, so a guest can't register the lead guest's document through the guest link, and the reverse.

## Considered Options

- **A booking-level name used only to prefill the first guest registration.** Tried first, then dropped: the name lived in two places that could drift apart, and the guest link could still fill or release the first registration, so the lead guest's registration could end up guest-written and hidden from the very person it belongs to.
- **Marking the first guest registration as the lead.** Rejected: every rule about guest registrations (guest link submission, slot order on reduction, coordinator visibility) would need an exception for one array position.
- **Letting the host and the coordinator release the lead guest's registration, keeping the names.** Tried, then removed: it only undid a submission that a correction can fix, and added two routes and a destructive action for it.
- **Leaving the lead guest out of the guest count.** Rejected: the guest count would no longer be the number of people staying, which is what the host enters and what the authorities ask about.
