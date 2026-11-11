import { isEmailAuthoritative } from './google-email-authority';

describe('isEmailAuthoritative', () => {
  it.each([
    ['plain gmail.com', 'a@gmail.com', undefined, true],
    ['googlemail.com', 'a@googlemail.com', undefined, true],
    ['uppercase email', 'A@GMAIL.COM', undefined, true],
    ['surrounding whitespace', '  a@gmail.com ', undefined, true],
    ['hd equal to domain', 'a@corp.example', 'corp.example', true],
    ['hd uppercase and padded', 'a@corp.example', ' CORP.Example ', true],
    [
      'multiple @ uses the last domain (gmail)',
      'a@evil.com@gmail.com',
      undefined,
      true,
    ],
    [
      'multiple @ with a non-gmail last domain',
      'a@gmail.com@evil.com',
      undefined,
      false,
    ],
    [
      'multiple @ with last-domain hd match',
      'a@gmail.com@corp.example',
      'corp.example',
      true,
    ],
    ['trailing dot on gmail domain', 'a@gmail.com.', undefined, false],
    [
      'trailing dot on email domain vs hd',
      'a@corp.example.',
      'corp.example',
      false,
    ],
    ['trailing dot on hd', 'a@corp.example', 'corp.example.', false],
    ['whitespace-only hd', 'a@corp.example', '   ', false],
    ['empty hd', 'a@corp.example', '', false],
    ['no hd for other domain', 'a@corp.example', undefined, false],
    ['empty local part', '@gmail.com', undefined, false],
    ['no @', 'gmail.com', undefined, false],
    ['empty domain with empty hd', 'a@', '', false],
    ['non-ASCII look-alike domain', 'a@gmaıl.com', undefined, false],
    [
      'non-ASCII domain with matching hd',
      'a@bücher.example',
      'bücher.example',
      true,
    ],
    [
      'non-ASCII domain vs punycode hd',
      'a@bücher.example',
      'xn--bcher-kva.example',
      false,
    ],
    ['hd of a parent domain', 'a@sub.corp.example', 'corp.example', false],
    ['hd of a subdomain', 'a@corp.example', 'sub.corp.example', false],
    ['gmail as a subdomain', 'a@evil.gmail.com', undefined, false],
    ['gmail as a suffix', 'a@notgmail.com', undefined, false],
  ])('%s', (_name, email, hd, expected) => {
    expect(isEmailAuthoritative(email, hd)).toBe(expected);
  });

  it('ignores a non-string hd', () => {
    expect(isEmailAuthoritative('a@corp.example', 5 as unknown as string)).toBe(
      false,
    );
  });
});
