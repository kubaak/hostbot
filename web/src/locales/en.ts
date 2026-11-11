/**
 * Interface strings. Components read text from here rather than inlining it,
 * so a Czech translation can be added without touching components.
 */
export const en = {
  appName: 'Hostomat',
  common: {
    loading: 'Loading…',
    retry: 'Try again',
    cancel: 'Cancel',
    optional: 'optional',
    skipToContent: 'Skip to content',
  },
  errors: {
    validation: 'Some of the information needs fixing.',
    network: 'Could not reach Hostomat. Check your connection and try again.',
    rateLimited: 'Too many attempts. Wait a minute, then try again.',
    conflict:
      'Someone else changed this at the same time. Reload to see the latest version.',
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
      noAccount: 'New to Hostomat?',
      signUpLink: 'Create an account',
    },
    signUp: {
      title: 'Create your host account',
      submit: 'Create account',
      pending: 'Creating account…',
      passwordHint: 'At least 8 characters.',
      displayNameHint: 'Shown to you in Hostomat.',
      emailTaken: 'An account with this email already exists.',
      hasAccount: 'Already have an account?',
      signInLink: 'Sign in',
    },
  },
  accommodations: {
    title: 'Accommodations',
    add: 'Add accommodation',
    created: (name: string) => `${name} was added.`,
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
        accommodationId: 'UbyPort accommodation ID',
        accommodationCode: 'UbyPort accommodation code',
        email: 'UbyPort reporting email',
      },
    },
  },
  bookings: {
    title: 'Bookings',
    emptyTitle: 'No bookings yet',
    emptyDescription: 'Bookings you create appear here.',
    columns: {
      reference: 'Reference',
      accommodation: 'Accommodation',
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
