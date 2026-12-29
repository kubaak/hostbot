# Hostbot

Hosts manage accommodations and bookings; coordinators and guests reach one booking or guest registration through shareable links, without accounts.

## Language

### Product

**Hostbot**:
The public name of the product for managing accommodations, bookings and guest registrations.
_Avoid_: Hostomat (former name)

### Actors

**Host**:
The account holder who owns accommodations and bookings.
_Avoid_: Owner, user, landlord

**Coordinator**:
The person who organizes a booking's group, hands out the guest link, and adds guest registrations for guests who can't, reached through the booking's coordinator link. The coordinator is the booking's lead guest.
_Avoid_: Group leader, organizer

**Lead guest**:
The guest the host names when creating a booking, who is the coordinator. Their registration sits beside the other guest registrations, counts towards the guest count, starts with their first and last name, and is written only by the host and the coordinator, never through the guest link. It can't be removed or released, only corrected.
_Avoid_: Main guest, primary guest, booker, first guest

**Guest**:
A person staying in a booking, who fills in their own guest registration through the guest link.
_Avoid_: Visitor, traveller

### Access

**Guest link**:
The one link a booking's guests share to register themselves. Generating a new one, or revoking it, stops new submissions through the old link; guest registrations already submitted are unaffected.
_Avoid_: Guest token, invitation, registration link

### Registration

**Guest registration**:
One guest's details in a booking. The lead guest's registration exists from the booking's creation and is pending until filled in; every other guest registration exists only once it is submitted. A booking holds at most as many guest registrations, the lead guest's included, as its guest count.
_Avoid_: Guest slot, guest form, check-in form

**Submission**:
Adding a guest registration to a booking, by a guest through the guest link or by the host or the coordinator; for the lead guest, filling in its pending registration for the first time.
_Avoid_: Save, completion

**Correction**:
A change to the details of an already submitted guest registration, made by the host or the coordinator. A guest can't correct a submission.
_Avoid_: Resubmission, update

**Author**:
Whoever entered a guest registration's current details: the guest, the coordinator, or the host. A host's correction keeps the existing author.
_Avoid_: Owner, source, filled by

**Guest-written**:
A guest registration whose author is the guest. No one but the host sees its details; the coordinator sees only its surname and given names, and the guest who wrote it can't read it back.
_Avoid_: Self-submitted, private registration

**Release**:
The host or the coordinator removing a guest registration from a booking, discarding its details unseen and freeing its place for another submission. It is how a guest's mistake gets fixed: the registration is released and the guest submits again. The lead guest's registration can't be released.
_Avoid_: Reset, delete, drop, unclaim

**Booking full**:
The state of a booking holding as many guest registrations as its guest count allows, in which no one can add another. The lead guest's registration always counts, pending or not: the guest link never fills it.
_Avoid_: Sold out, at capacity

**Replacement**:
A coordinator discarding a guest-written registration's details by entering new ones without seeing the old ones.
_Avoid_: Overwrite, reset

### Notifications

**Guest registration notification**:
The email a host receives each time a guest makes a submission, or a coordinator makes a submission or a correction, to a guest registration in one of the host's bookings.
_Avoid_: Submission notification, alert, guest-submitted email
