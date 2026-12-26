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
The person who organizes a booking's group, hands out guest links, and fills in guest registrations for guests who can't, reached through the booking's coordinator link.
_Avoid_: Group leader, organizer

**Guest**:
A person staying in a booking, who fills in their own guest registration through a guest link.
_Avoid_: Visitor, traveller

### Registration

**Guest registration**:
One guest's slot in a booking, holding that guest's details; it is either pending or submitted.
_Avoid_: Guest slot, guest form, check-in form

**Submission**:
The first time a guest registration moves from pending to submitted.
_Avoid_: Save, completion

**Correction**:
A change to the details of an already submitted guest registration.
_Avoid_: Resubmission, update

**Author**:
Whoever entered a guest registration's current details: the guest, the coordinator, or the host. A host's correction keeps the existing author.
_Avoid_: Owner, source, filled by

**Guest-written**:
A guest registration whose author is the guest. Its details are never shown to the coordinator, not even through a guest link: no guest link shows them, so a guest coming back fills the form in again.
_Avoid_: Self-submitted, private registration

**Replacement**:
A coordinator discarding a guest-written registration's details by entering new ones without seeing the old ones.
_Avoid_: Overwrite, reset

### Notifications

**Guest registration notification**:
The email a host receives each time a guest or a coordinator makes a submission or a correction to a guest registration in one of the host's bookings.
_Avoid_: Submission notification, alert, guest-submitted email
