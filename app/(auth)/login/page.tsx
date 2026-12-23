import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { LoginForm } from './_components/login-form'

export const metadata = { title: 'Iniciar sesión — WowScore' }

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) redirect('/dashboard')

  const { registered, confirmado, error } = await searchParams
  const notice =
    registered === 'true'
      ? 'registered'
      : confirmado === '1'
        ? 'confirmed'
        : error === 'InvalidToken' || error === 'LinkExpired'
          ? 'link-expired'
          : null
  return <LoginForm notice={notice} />
}
