# Coordinators fill in guest registrations, but never see guest-written details

Some guests can't fill in their own guest registration (no device, a disability), so the coordinator may be the only person who can. This replaces the earlier rule that coordinators never receive guest personal data: a coordinator can now view and edit a guest registration's details unless it is guest-written. A guest-written registration can only be replaced, and the coordinator never sees the old details. Each registration records its author, and a host's correction keeps the existing author, so a host fixing a typo doesn't expose a guest's details to the coordinator.

The coordinator holds the raw token of every guest link they generate, and may be handed one the host issued, so hiding details on the coordinator's own pages isn't enough. No guest link shows guest-written details, whoever issued it, not even to the guest. A guest link is good for one session: a guest coming back opens an empty form, and saving it replaces the details. The guest page keeps a draft in memory, so the guest can correct a save without reloading. The cost: a guest can't review their submission later.

## Considered Options

- **All details visible to the coordinator.** Rejected: guests' own input would be exposed to another member of their group.
- **A sticky "guest-written" flag next to a last-writer field.** Rejected in favour of one author field, where a host's correction keeps the existing author.
- **Binding a guest link to the first device that opens it.** Rejected: it breaks for guests who switch devices, and a coordinator could open the link first and lock the guest out.
- **Accepting that coordinator-issued links leak.** Rejected: it would defeat the purpose of hiding guest-written details.
- **Recording who issued each guest link, and letting host-issued links show the details.** Rejected: guests don't need to review a past submission, so the extra state and rule weren't worth it.
