import type { PurposeCode } from '@/api/types';

/**
 * Labels for the API's purpose-of-stay codes. Typed as a full record, so a
 * code added to or removed from the API fails the type check here.
 */
export const purposesEn: Record<PurposeCode, string> = {
  '00': 'Medical',
  '01': 'Business',
  '02': 'Cultural',
  '03': 'Family or Friends Visit',
  '04': 'Invitation',
  '05': 'Official (Political)',
  '06': 'Self-employed / Business',
  '07': 'Sports',
  '10': 'Tourism',
  '11': 'Study (training, internship)',
  '12': 'Transit',
  '13': 'Airport Transit',
  '27': 'Employment',
  '38': 'Training',
  '52': 'Seasonal Employment',
  '93': 'ADS Visa – Memorandum of Understanding',
  '99': 'Other',
};
