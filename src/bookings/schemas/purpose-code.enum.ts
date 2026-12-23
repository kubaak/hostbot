/**
 * Purpose-of-stay codes accepted for guest registrations. Values are the
 * two-digit codes that are stored and sent; the SPA maps each to its label.
 */
export enum PurposeCode {
  Medical = '00',
  Business = '01',
  Cultural = '02',
  FamilyOrFriendsVisit = '03',
  Invitation = '04',
  Official = '05',
  SelfEmployed = '06',
  Sports = '07',
  Tourism = '10',
  Study = '11',
  Transit = '12',
  AirportTransit = '13',
  Employment = '27',
  Training = '38',
  SeasonalEmployment = '52',
  AdsVisa = '93',
  Other = '99',
}
