import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { describeError, isApiError } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { safeReturnTo } from '@/lib/safe-return-to';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useSignIn } from './api';
import { GoogleSignIn } from './GoogleSignIn';
import { signInSchema, type SignInValues } from './schemas';

/** Set by the signup page when the account exists but signin failed. */
export interface SignInLocationState {
  accountCreated?: boolean;
  email?: string;
}

export function SignInPage() {
  const text = strings.auth.signIn;
  useDocumentTitle(text.title);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const locationState = useLocation().state as SignInLocationState | null;
  const signIn = useSignIn();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: locationState?.email ?? '', password: '' },
  });

  const onSubmit = handleSubmit((values) => {
    signIn.mutate(values, {
      onSuccess: () => {
        void navigate(safeReturnTo(searchParams.get('returnTo')), {
          replace: true,
        });
      },
    });
  });

  const failure = signIn.isError
    ? isApiError(signIn.error, 'unauthorized')
      ? { summary: text.invalidCredentials, details: [] }
      : describeError(signIn.error)
    : null;

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{text.title}</h1>

      {searchParams.get('error') === 'google' && (
        <Alert variant="error" title={strings.auth.google.failed} />
      )}
      {locationState?.accountCreated && !failure && (
        <Alert variant="success" title={text.accountCreated} />
      )}
      {failure && (
        <Alert
          variant="error"
          title={failure.summary}
          details={failure.details}
        />
      )}

      <GoogleSignIn returnTo={safeReturnTo(searchParams.get('returnTo'))} />

      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <TextField
          label={strings.auth.email}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          label={strings.auth.password}
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" pending={signIn.isPending}>
          {signIn.isPending ? text.pending : text.submit}
        </Button>
      </form>

      <p className="text-sm text-stone-600">
        {text.noAccount}{' '}
        <Link
          to="/signup"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          {text.signUpLink}
        </Link>
      </p>
    </>
  );
}
