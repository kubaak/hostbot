/**
 * Who entered a guest registration's current details. A host's correction
 * keeps the existing author, so a guest-written registration stays hidden
 * from the coordinator. A submitted registration without an author counts
 * as guest-written, failing closed.
 */
export enum RegistrationAuthor {
  Guest = 'guest',
  Coordinator = 'coordinator',
  Host = 'host',
}
