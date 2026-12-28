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
The person who organizes a booking's group, hands out the guest link, and fills in guest registrations for guests who can't, reached through the booking's coordinator link.
_Avoid_: Group leader, organizer

**Guest**:
A person staying in a booking, who fills in their own guest registration through the guest link.
_Avoid_: Visitor, traveller

### Access

**Guest link**:
The one link a booking's guests share to register themselves. Generating a new one, or revoking it, stops new submissions through the old link; guest registrations already submitted are unaffected.
_Avoid_: Guest token, invitation, registration link

### Registration

**Guest registration**:
One guest's slot in a booking, holding that guest's details; it is either pending or submitted. A booking has as many as its guest count.
_Avoid_: Guest slot, guest form, check-in form

**Submission**:
The first time a guest registration moves from pending to submitted.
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
The host or the coordinator returning a submitted guest registration to pending, discarding its details unseen. It is how a guest's mistake gets fixed: the registration is released and the guest submits again.
_Avoid_: Reset, delete, drop, unclaim

**Booking full**:
The state of a booking with no pending guest registration, in which the guest link can't add another guest.
_Avoid_: Sold out, at capacity

**Replacement**:
A coordinator discarding a guest-written registration's details by entering new ones without seeing the old ones.
_Avoid_: Overwrite, reset

### Notifications

**Guest registration notification**:
The email a host receives each time a guest makes a submission, or a coordinator makes a submission or a correction, to a guest registration in one of the host's bookings.
_Avoid_: Submission notification, alert, guest-submitted email
