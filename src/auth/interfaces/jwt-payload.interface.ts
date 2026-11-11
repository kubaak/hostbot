export interface JwtPayload {
  sub: string;
  /** Session version of the host when the token was issued. Absent means 0. */
  sv?: number;
}
