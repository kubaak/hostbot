import { z } from 'zod';
import { strings } from '@/locales';

// Mirrors SignInDto and SignUpDto. The server stays authoritative.

const email = z
  .string()
  .trim()
  .min(1, strings.errors.required)
  .pipe(z.email(strings.errors.email).max(320, strings.errors.tooLong(320)));

export const signInSchema = z.object({
  email,
  password: z.string().min(1, strings.errors.required),
});

export type SignInValues = z.infer<typeof signInSchema>;

export const signUpSchema = z.object({
  email,
  displayName: z.string().trim().max(200, strings.errors.tooLong(200)),
  password: z.string().min(8, strings.errors.tooShort(8)),
});

export type SignUpValues = z.infer<typeof signUpSchema>;
