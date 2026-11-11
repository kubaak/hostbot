import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { describeError, isApiError } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { DEFAULT_HOST_ROUTE } from '@/lib/safe-return-to';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useSignIn, useSignUp } from './api';
import { GoogleSignIn } from './GoogleSignIn';
import { signUpSchema, type SignUpValues } from './schemas';
import type { SignInLocationState } from './SignInPage';

export function SignUpPage() {
  const text = strings.auth.signUp;
  useDocumentTitle(text.title);

  const navigate = useNavigate();
  const signUp = useSignUp();
  const signIn = useSignIn();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: '', displayName: '', password: '' },
  });

  const onSubmit = handleSubmit((values) => {
    const credentials = { email: values.email, password: values.password };

    signUp.mutate(
      { ...credentials, displayName: values.displayName || undefined },
      {
        // Signup sets no session cookie, so sign in straight away. If that
        // fails (for example, rate limited), the account still exists: send
        // the host to signin rather than showing a signup error.
        onSuccess: () =>
          signIn.mutate(credentials, {
            onSuccess: () => {
              void navigate(DEFAULT_HOST_ROUTE, { replace: true });
            },
            onError: () => {
              void navigate('/signin', {
                replace: true,
                state: {
                  accountCreated: true,
                  email: values.email,
                } satisfies SignInLocationState,
              });
            },
          }),
      },
    );
  });

  const failure = signUp.isError
    ? isApiError(signUp.error, 'conflict')
      ? { summary: text.emailTaken, details: [] }
      : describeError(signUp.error)
    : null;

  const pending = signUp.isPending || signIn.isPending;

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{text.title}</h1>

      {failure && (
        <Alert
          variant="error"
          title={failure.summary}
          details={failure.details}
        />
      )}

      <GoogleSignIn returnTo={DEFAULT_HOST_ROUTE} />

      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <TextField
          label={strings.auth.email}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          label={strings.auth.displayName}
          optional
          autoComplete="name"
          hint={text.displayNameHint}
          error={errors.displayName?.message}
          {...register('displayName')}
        />
        <TextField
          label={strings.auth.password}
          type="password"
          autoComplete="new-password"
          hint={text.passwordHint}
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" pending={pending}>
          {pending ? text.pending : text.submit}
        </Button>
      </form>

      <p className="text-sm text-stone-600">
        {text.hasAccount}{' '}
        <Link
          to="/signin"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          {text.signInLink}
        </Link>
      </p>
    </>
  );
}
