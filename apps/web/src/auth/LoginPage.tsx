import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type LoginInput } from '@galgalook/shared';
import { LogIn } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../api/http.ts';
import { Field } from '../components/Field.tsx';
import { LoadingState } from '../components/States.tsx';
import { buttonClass, inputClass } from '../components/ui.ts';
import { AuthPageLayout, FormAlert } from './AuthPageLayout.tsx';
import { PasswordInput } from './PasswordInput.tsx';
import { safeNextPath } from './safeNextPath.ts';
import { login } from './session.ts';
import { useAuth } from './useAuth.ts';
import { useFocusFirstError } from '../lib/focusError.ts';
import { useAppSettings } from '../api/settings.ts';
import { rememberMeHint } from './rememberMeHint.ts';


export function LoginPage() {
  const auth = useAuth();
  const appSettings = useAppSettings();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNextPath(params.get('next'));
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<LoginInput>({
    shouldFocusError: false,
    resolver: zodResolver(loginSchema),
    defaultValues: { fullName: '', password: '', rememberMe: false },
  });
  useFocusFirstError(submitCount);

  if (auth.status === 'loading') return <LoadingState label="בודקים חיבור…" />;
  if (auth.status === 'authenticated') return <Navigate to={next} replace />;


  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await login(values.fullName, values.password, values.rememberMe);
      navigate(next, { replace: true });
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : 'הכניסה נכשלה. נסו שוב.');
    }
  });

  return (
    <AuthPageLayout title="כניסה למערכת">
      {serverError ? (
        <FormAlert key={serverError} kind="error">
          {serverError}
        </FormAlert>
      ) : null}
      {!serverError && auth.reason === 'expired' ? <FormAlert kind="info">החיבור הסתיים. יש להתחבר מחדש.</FormAlert> : null}
      {!serverError && auth.reason === 'logged-out' ? <FormAlert kind="info">יצאת מהמערכת.</FormAlert> : null}
      {!serverError && auth.reason === 'logged-out-all' ? <FormAlert kind="info">יצאת מכל המכשירים.</FormAlert> : null}

      <form onSubmit={onSubmit} noValidate className="space-y-4 sm:space-y-5">
        <Field label="שם מלא" error={errors.fullName?.message}>
          {(p) => (
            <input
              {...p}
              {...register('fullName')}
              className={`${inputClass} text-right`}
              dir="rtl"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          )}
        </Field>
        <Field label="סיסמה" error={errors.password?.message}>
          {(p) => <PasswordInput {...p} {...register('password')} autoComplete="current-password" />}
        </Field>
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium text-navy-900">
            <input type="checkbox" {...register('rememberMe')} aria-describedby="remember-hint" className="size-5 accent-teal-700" />
            זכור אותי במכשיר הזה
          </label>
          <p id="remember-hint" className="text-sm text-navy-600">
            {rememberMeHint(appSettings.data?.rememberMeDays)}
          </p>
        </div>
        <button type="submit" className={buttonClass('primary', 'w-full')} disabled={isSubmitting}>
          <LogIn aria-hidden="true" className="size-5" />
          {isSubmitting ? 'נכנסים…' : 'כניסה'}
        </button>
      </form>
      <p className="mt-4 text-center sm:mt-6">
        <Link to="/forgot-password" className="font-medium text-teal-800 underline underline-offset-2 hover:text-teal-950">
          שכחתי סיסמה
        </Link>
      </p>
      <p className="mt-3 text-center text-sm">
        <Link to="/accessibility" className="text-navy-700 underline underline-offset-2 hover:text-navy-950">
          הצהרת נגישות
        </Link>
      </p>
    </AuthPageLayout>
  );
}
