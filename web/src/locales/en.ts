import { citizenshipsEn } from './citizenships.en';
import { purposesEn } from './purposes.en';

/**
 * Interface strings. Components read text from here rather than inlining it,
 * so a Czech translation can be added without touching components.
 */
export const en = {
  guest: {
    title: 'Guest registration',
    leadTitle: 'Lead guest registration',
    /** The host's page for adding a registration. */
    newTitle: 'Add a guest',
    /** Shown to guests above the form, one string per paragraph. */
    explanation: [
      'This registration is a legal requirement for all hosts and is a standard procedure applied by hotels and apartments alike. The data is stored only for the period required by law and is used exclusively for the purposes of the City of Pilsen and Czech Foreign Police.',
      'Thank you for your understanding.',
    ],
    /** Above the form, before the guest's first submission. */
    howItWorks:
      'Fill in the form once for each guest. You can register the others in your group from this browser, or they can open the same link themselves. A submitted registration can’t be changed here.',
    saved: 'Your registration has been saved.',
    /** On the guest page after a submission. */
    submitted: 'The registration has been submitted.',
    /** Under it: a submission can't be read back or corrected by the guest. */
    submittedHint:
      'For your privacy it isn’t shown again. To correct it, ask your coordinator to release it, then submit it again.',
    newGuestTitle: 'New guest',
    addAnother: 'Add another guest',
    cancelEdit: 'Cancel',
    /** The booking holds as many registrations as its guest count allows. */
    full: 'All guests of this booking are registered. If someone is missing, contact your coordinator.',
    save: 'Save registration',
    saving: 'Saving…',
    stay: 'Stay',
    viewEdit: 'View or edit registration',
    back: 'Back to booking',
    reload: 'Refresh and review latest saved details',
    latest: 'Latest saved details (your draft is preserved)',
    yes: 'Yes',
    no: 'No',
    empty: '—',
    dateError: 'Enter a valid date.',
    citizenshipError: 'Select your citizenship.',
    citizenshipPlaceholder: 'Select a country',
    /** Display names for the citizenship codes, keyed by code. */
    citizenships: citizenshipsEn,
    purposeError: 'Select the purpose of your stay.',
    purposePlaceholder: 'Select a purpose',
    /** Labels for the purpose-of-stay codes, keyed by code. */
    purposes: purposesEn,
    end: 'Finish',
    ended:
      'Done. The guests you registered stay registered. To register someone else, open the link again.',
    unavailable:
      'This registration link is unavailable. Contact your coordinator for a new link.',
    unavailableDetail:
      'If you opened a different registration link in this browser, only the most recent one stays active.',
    required: 'This field is required.',
    invalid: 'Review the highlighted fields.',
    readOnly: 'This booking is closed. Registration details are read-only.',
    addressHint: 'Street, City, Country, Postal code',
    labels: {
      givenNames: 'First Name',
      surname: 'Last Name',
      dateOfBirth: 'Date of Birth',
      permanentHomeAddress: 'Permanent Home Address',
      citizenshipCode: 'Citizenship',
      documentNumber: 'Passport or ID Number',
      hasPermanentResidenceInCzechRepublic:
        'Do you have permanent residence in the Czech Republic?',
      purposeCode: 'Purpose of Stay in the Czech Republic',
      visaNumber: 'Visa Number (if applicable)',
    },
  },
  coordinator: {
    title: 'Booking coordination',
    description:
      'You are the lead guest: fill in your own registration below. Send the guest link to everyone else in your group: each guest fills in their own registration. You can also fill in the details yourself for a guest who can’t. Of the details a guest entered themselves, you see only their name.',
    stay: 'Stay',
    progress: (submitted: number, total: number) =>
      `${submitted} of ${total} guests submitted`,
    deadline:
      'The guest link stops working when the check-in day begins. After that, contact your host.',
    guestLink: {
      title: 'Guest link',
      description:
        'One link for all guests of this booking. Each guest who opens it registers themselves.',
      active: 'The guest link is active.',
      none: 'There is no active guest link.',
      generate: 'Generate guest link',
      generating: 'Generating…',
      replace: 'Create new guest link',
      replaceConfirm:
        'The current guest link stops adding guests. Guests who already registered keep their registrations. Create a new link?',
      replaceConfirmAction: 'Yes, create',
      revoke: 'Revoke guest link',
      revoking: 'Revoking…',
      revokeConfirm:
        'The guest link stops adding guests. Guests who already registered keep their registrations. Revoke it?',
      revokeConfirmAction: 'Yes, revoke',
      revoked: 'Guest link revoked.',
      nothingToRevoke:
        'There is no active guest link to revoke. It may have been revoked already.',
      issueFailed:
        'The guest link could not be issued. The booking may have changed. Refresh and try again.',
    },
    /** The first-visit walkthrough, shown while the lead guest is pending. */
    wizard: {
      back: 'Back',
      continue: 'Continue',
      introTitle: 'Before your stay',
      introLaw:
        'The law requires accommodation providers to register every guest who stays with them. Your host needs a few details from each person in your group: name, date of birth, citizenship, passport or ID number and home address.',
      introStay: (accommodation: string, stay: string, guests: number) =>
        `You are staying at ${accommodation}, ${stay}, ${guests === 1 ? 'as one guest' : `as a group of ${guests}`}.`,
      introSteps: (guests: number) =>
        guests === 1
          ? 'You are the lead guest. All you need to do is fill in your own registration.'
          : 'You are the lead guest. First you fill in your own registration, then you choose how the rest of your group registers.',
      introPrivacy:
        'Only your host sees these details. Guests who register themselves stay private: you see only their names.',
      introDeadline:
        'Please finish before the check-in day begins. After that, contact your host.',
      start: 'Start',
      leadTitle: 'Your details',
      leadDescription: 'Fill in your own registration as the lead guest.',
      leadRequired: 'Save your registration to continue.',
      choiceTitle: 'The rest of your group',
      remaining: (count: number) =>
        count === 1
          ? '1 more guest still needs to register.'
          : `${count} more guests still need to register.`,
      choiceDescription:
        'You can share a link with the others, so each of them fills in their own registration. Would you like to register some of them yourself first, for example children or someone who can’t do it themselves?',
      choiceMixed:
        'You can combine both: guests you register yourself take their places first, and the link covers the rest.',
      registerSome: 'Yes, register some myself',
      shareOnly: 'No, just share the link',
      guestsTitle: 'Register guests yourself',
      guestsDescription:
        'Add the guests you want to register yourself, one at a time. Then continue to share the link with the others.',
      linkTitle: 'Share the guest link',
      linkDescription:
        'Generate the link and send it to the guests who haven’t registered yet. You can also do this later from the overview.',
      finish: 'Finish',
      doneTitle: 'All set',
      doneDescription:
        'Every guest of this booking is registered. You can review or correct the registrations until the check-in day begins.',
      toOverview: 'Go to overview',
    },
    guestsTitle: 'Guests',
    slot: (number: number) => `Guest ${number}`,
    leadSlot: 'Guest 1 · Lead guest (you)',
    leadDescription:
      'Your own registration. Guests using the guest link can’t see or fill it.',
    /** How many guests the guest count still leaves room for. */
    missing: (count: number) =>
      count === 1
        ? '1 more guest still to register.'
        : `${count} more guests still to register.`,
    allRegistered: 'All guests are registered.',
    addGuest: 'Add a guest',
    addGuestTitle: 'New guest',
    added: 'Guest added.',
    release: 'Clear registration',
    releasing: 'Clearing…',
    releaseConfirm:
      'This discards this registration and its details, unseen, so another guest can register in its place. Use it for a guest who registered twice. Continue?',
    releaseConfirmAction: 'Yes, clear',
    released: 'Registration cleared.',
    nothingToRelease:
      'This registration is already gone. Refresh the list to see the latest.',
    author: {
      guest: 'Filled in by the guest',
      coordinator: 'Filled in by you',
      host: 'Filled in by the host',
    },
    fillIn: 'Fill in details',
    edit: 'View or edit details',
    loadingDetails: 'Loading details…',
    replaceDetails: 'Enter new details',
    replaceDetailsConfirm:
      'This guest filled in their own details, which you can’t see. Saving new details discards theirs for good. Continue?',
    replaceDetailsConfirmAction: 'Yes, enter new details',
    replacing:
      'You are entering new details for this guest. Saving discards the details the guest entered.',
    closeForm: 'Close',
    detailsUnavailable:
      'These details can’t be shown. The guest may have filled them in since. Refresh the list and try again.',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    refreshFailed: 'The latest progress could not be loaded.',
    end: 'End coordinator session',
    ended: 'Coordinator session ended. Reopen your original link to continue.',
    unavailable:
      'This coordinator link is unavailable. Contact your host for a new link.',
    unavailableDetail:
      'If you opened a different coordinator link in this browser, only the most recent one stays active.',
  },
  appName: 'Hostbot',
  common: {
    loading: 'Loading…',
    retry: 'Try again',
    cancel: 'Cancel',
    skipToContent: 'Skip to content',
  },
  errors: {
    validation: 'Some of the information needs fixing.',
    network: 'Could not reach Hostbot. Check your connection and try again.',
    rateLimited: 'Too many attempts. Wait a minute, then try again.',
    conflict:
      'Someone else changed this at the same time. Reload to see the latest version.',
    duplicateDocument:
      'This passport or ID number is already registered for this booking. If that’s a mistake, contact your coordinator.',
    bookingFull:
      'All guests of this booking are already registered. If someone is missing, contact your coordinator.',
    notFound: 'This item could not be found.',
    server: 'Something went wrong on our side. Try again in a moment.',
    unknown: 'Something went wrong. Try again.',
    required: 'This field is required.',
    tooLong: (max: number) => `Use at most ${max} characters.`,
    tooShort: (min: number) => `Use at least ${min} characters.`,
    email: 'Enter a valid email address.',
  },
  nav: {
    label: 'Main',
    bookings: 'Bookings',
    accommodations: 'Accommodations',
    signOut: 'Sign out',
    signOutFailed: 'Sign-out failed. Try again.',
  },
  auth: {
    email: 'Email',
    password: 'Password',
    displayName: 'Display name',
    google: {
      continue: 'Continue with Google',
      or: 'or',
      failed:
        "Google sign-in didn't work. Try again or use your email and password.",
      completing: 'Finishing sign-in…',
    },
    signIn: {
      title: 'Sign in',
      submit: 'Sign in',
      pending: 'Signing in…',
      invalidCredentials: 'The email or password is incorrect.',
      accountCreated: 'Your account was created. Sign in to continue.',
      noAccount: 'New to Hostbot?',
      signUpLink: 'Create an account',
    },
    signUp: {
      title: 'Create your host account',
      submit: 'Create account',
      pending: 'Creating account…',
      passwordHint: 'At least 8 characters.',
      displayNameHint: 'Shown to you in Hostbot.',
      emailTaken: 'An account with this email already exists.',
      hasAccount: 'Already have an account?',
      signInLink: 'Sign in',
    },
  },
  accommodations: {
    title: 'Accommodations',
    add: 'Add accommodation',
    created: (name: string) => `${name} was added.`,
    deleted: (name: string) => `${name} was deleted.`,
    emptyTitle: 'No accommodations yet',
    emptyDescription:
      'Add the places you rent out. Every booking belongs to an accommodation.',
    columns: {
      name: 'Name',
      address: 'Address',
      timeZone: 'Time zone',
    },
    noAddress: 'No address',
    form: {
      title: 'Add accommodation',
      name: 'Name',
      address: 'Address',
      timeZone: 'Time zone',
      timeZoneHint:
        'Guest and coordinator links expire at midnight before check-in in this time zone.',
      timeZoneInvalid:
        'Choose a time zone from the list, such as Europe/Prague.',
      submit: 'Add accommodation',
      pending: 'Adding…',
      ubyport: {
        toggle: 'Configure UbyPort reporting',
        description:
          'UbyPort export is not available yet. These details are saved for when it is.',
        heading: 'UbyPort reporting',
        cannotRemove:
          'Removing saved UbyPort details is not supported yet. You can change them.',
        accommodationId: 'UbyPort accommodation ID',
        accommodationCode: 'UbyPort accommodation code',
        email: 'UbyPort reporting email',
      },
    },
    detail: {
      title: 'Edit accommodation',
      backToAccommodations: 'Back to accommodations',
      notFoundTitle: 'Accommodation not found',
      notFoundDescription: 'It may have been deleted, or the link is wrong.',
      timeZoneHint:
        'Existing bookings keep the name and time zone they were created with. Changes apply to new bookings.',
      addressCannotClear:
        'Clearing the address is not supported yet. Enter a new address instead.',
      save: 'Save changes',
      saving: 'Saving…',
      saved: 'Accommodation updated.',
      notSavedGone:
        'Your changes were not saved. This accommodation could not be found, and may have been deleted.',
      unchanged: 'Change something to enable saving.',
      delete: {
        title: 'Delete accommodation',
        description:
          'Deleting only hides this accommodation from your list and from new bookings. Existing bookings stay open, and their guest and coordinator links keep working.',
        action: 'Delete accommodation',
        confirm: 'Delete',
        message: (name: string) =>
          `Delete ${name}? Existing bookings stay open and their links keep working. This cannot be undone from Hostbot.`,
        pending: 'Deleting…',
      },
    },
  },
  bookings: {
    title: 'Bookings',
    emptyTitle: 'No bookings yet',
    emptyDescription: 'Bookings you create appear here.',
    newBooking: 'New booking',
    backToBookings: 'Back to bookings',
    viewBooking: 'View booking',
    viewBookingLabel: (stay: string) => `View booking for ${stay}`,
    columns: {
      reference: 'Reference',
      accommodation: 'Accommodation',
      leadGuest: 'Lead guest',
      stay: 'Stay',
      guests: 'Guests',
      status: 'Status',
    },
    noReference: 'No reference',
    status: {
      open: 'Open',
      completed: 'Completed',
      cancelled: 'Cancelled',
    },
    form: {
      createTitle: 'New booking',
      accommodation: 'Accommodation',
      choosePlaceholder: 'Choose an accommodation',
      checkIn: 'Date of check-in',
      checkOut: 'Date of check-out',
      guestCount: 'Number of guests',
      guestCountHint: 'Including the lead guest. Between 1 and 50.',
      externalReference: 'Reference',
      externalReferenceHint: 'For example the number from a booking platform.',
      create: 'Create booking',
      creating: 'Creating…',
      checkOutAfterCheckIn: 'Check-out must be after check-in.',
      guestCountInvalid: 'Enter a whole number from 1 to 50.',
      leadGuest: 'Lead guest',
      leadGuestFirstName: 'First name',
      leadGuestLastName: 'Last name',
      leadGuestHint:
        'The person you send the coordinator link to. You or they fill in their other details later; guests using the guest link can’t.',
      noAccommodationsTitle: 'Add an accommodation first',
      noAccommodationsDescription:
        'A booking belongs to an accommodation, so add one before creating bookings.',
      addAccommodation: 'Add accommodation',
    },
    created: {
      title: 'Booking created',
      description:
        'Send the coordinator link to the person who will manage this booking.',
    },
    link: {
      coordinatorLabel: 'Coordinator link',
      guestLabel: 'Guest link',
      copy: 'Copy link',
      copied: 'Copied',
      copyUnavailable:
        'Copying is not available here. Select the link and copy it.',
      warning:
        'This link is shown only once. Copy it now: once you leave or dismiss this panel it cannot be shown again, and you would have to generate a new one.',
      dismiss: 'Dismiss',
    },
    detail: {
      title: 'Booking',
      summary: 'Booking summary',
      notFoundTitle: 'Booking not found',
      notFoundDescription:
        'This booking does not exist or is not one of yours.',
      accommodation: 'Accommodation',
      stay: 'Stay',
      leadGuest: 'Lead guest',
      status: 'Status',
      reference: 'Reference',
      guestsSubmitted: (submitted: number, total: number) =>
        `${submitted} of ${total} submitted`,
      guests: 'Guests',
    },
    edit: {
      title: 'Edit booking',
      notEditable:
        'This booking is no longer open, so it can no longer be edited.',
      save: 'Save changes',
      saving: 'Saving…',
      saved: 'Booking updated.',
      unchanged: 'Change something to enable saving.',
      referenceCannotClear:
        'Clearing the reference is not supported yet. Enter a new reference instead.',
      conflictTitle: 'This booking was changed elsewhere.',
      conflictDescription:
        'Reload the latest version. Your edits stay in the form, and nothing is saved until you save again.',
      reload: 'Reload booking',
      reloading: 'Reloading…',
      notEditableNow:
        'This booking can no longer be edited. It may have been closed.',
      guestCountHint: (minimum: number) =>
        minimum > 1
          ? `Including the lead guest. Between ${minimum} (the guests registered so far) and 50.`
          : 'Including the lead guest. Between 1 and 50.',
      guestCountBelowRegistered: (minimum: number) =>
        `${minimum} guests are registered, the lead guest included. Clear registrations first to go lower.`,
    },
    guests: {
      title: 'Guest registrations',
      slot: (number: number) => `Guest ${number}`,
      leadSlot: 'Guest 1 · Lead guest',
      status: {
        pending: 'Pending',
        submitted: 'Submitted',
      },
      submittedAt: 'Submitted',
      /** How many guests the guest count still leaves room for. */
      missing: (count: number) =>
        count === 1
          ? '1 more guest still to register.'
          : `${count} more guests still to register.`,
      allRegistered: 'All guests are registered.',
      addGuest: 'Add a guest',
      added: 'Guest added.',
      author: {
        guest: 'Filled in by the guest',
        coordinator: 'Filled in by the coordinator',
        host: 'Filled in by you',
      },
      release: 'Clear registration',
      releasing: 'Clearing…',
      releaseConfirm:
        'This deletes this registration and its details, so another guest can register in its place. Use it for a guest who registered twice. Continue?',
      releaseConfirmAction: 'Yes, clear',
      released: 'Registration cleared.',
    },
    guestLink: {
      title: 'Guest link',
      description:
        'One link for all guests of this booking. Each guest who opens it registers themselves. The coordinator can also issue it.',
      active: 'The guest link is active.',
      none: 'There is no active guest link.',
      generate: 'Generate guest link',
      generating: 'Generating…',
      generateConfirm:
        'If a guest link exists, it stops adding guests. Guests who already registered keep their registrations. Generate a new link?',
      generateConfirmAction: 'Yes, generate',
      revoke: 'Revoke guest link',
      revoking: 'Revoking…',
      revokeConfirm:
        'The guest link stops adding guests. Guests who already registered keep their registrations. Revoke it?',
      revokeConfirmAction: 'Yes, revoke',
      revoked: 'Guest link revoked.',
      nothingToRevoke: 'There is no active guest link to revoke.',
    },
    coordinator: {
      title: 'Coordinator access',
      description:
        'The coordinator manages this booking through a shared link, without an account.',
      generate: 'Generate new coordinator link',
      generating: 'Generating…',
      generateConfirm:
        'This replaces the previous coordinator link, which stops working, and restores access if it was revoked. Generate a new link?',
      generateConfirmAction: 'Yes, generate',
      revoke: 'Revoke coordinator access',
      revoking: 'Revoking…',
      revokeConfirm:
        'The coordinator loses access with their current link. The guest link keeps working. Revoke access?',
      revokeConfirmAction: 'Yes, revoke',
      revoked: 'Coordinator access revoked.',
      closed:
        'This booking is closed, so new links can no longer be issued. You can still revoke access.',
    },
    changedMeanwhile:
      'The booking changed at the same time. Try again in a moment.',
    linkUnavailable: {
      title: 'A link could not be issued.',
      description:
        'Links cannot be issued once the booking is closed or the check-in deadline has passed (midnight at the start of check-in). Changing the check-in date to a later day makes links available again.',
    },
    confirm: {
      cancel: 'Cancel',
    },
  },
  notFound: {
    title: 'Page not found',
    description: 'The page you are looking for does not exist or has moved.',
    action: 'Go to bookings',
  },
  routeError: {
    title: 'Something went wrong',
    description: 'The page could not be displayed. Reloading usually helps.',
    action: 'Reload page',
  },
} as const;
