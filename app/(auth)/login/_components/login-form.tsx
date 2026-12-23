'use client'

import { useState } from 'react'
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import Link from 'next/link'
import { Envelope } from '@phosphor-icons/react'
import { loginAction } from '@/lib/actions/auth'
import { track } from '@/lib/analytics'
import { FormCard } from '@/components/ui/FormCard'
import { InputField } from '@/components/ui/InputField'
import { PasswordField } from '@/components/ui/PasswordField'

function SubmitButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-primary w-full"
      style={{ opacity: pending ? 0.7 : 1 }}
    >
      {pending ? 'Entrando…' : 'Iniciar sesión'}
    </button>
  )
}

export type LoginNotice = 'registered' | 'confirmed' | 'link-expired' | null

const NOTICES: Record<Exclude<LoginNotice, null>, { text: string; ok: boolean }> = {
  registered: {
    ok: true,
    text: 'Cuenta creada. Te enviamos un correo: da clic en "Confirmar mi cuenta" para entrar. Si no lo ves, revisa spam.',
  },
  confirmed: {
    ok: true,
    text: 'Tu correo quedó confirmado. Inicia sesión para entrar a Wow Score.',
  },
  'link-expired': {
    ok: false,
    text: 'Ese enlace ya se usó o expiró. Si ya confirmaste tu correo, inicia sesión. Si no, regístrate de nuevo o pide otro enlace.',
  },
}

export function LoginForm({ notice }: { notice: LoginNotice }) {
  const [state, action] = useActionState(loginAction, undefined)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  return (
    <FormCard title="Iniciar sesión" subtitle="Accede a tu cuenta de WowScore">
      {notice && (
        <p
          role="status"
          className="mb-4 rounded-lg p-3 text-sm"
          style={
            NOTICES[notice].ok
              ? {
                  background: 'rgba(22,163,74,0.08)',
                  color: 'var(--color-success)',
                  border: '1px solid rgba(22,163,74,0.2)',
                }
              : {
                  background: 'rgba(220,38,38,0.06)',
                  color: 'var(--color-error)',
                  border: '1px solid rgba(220,38,38,0.2)',
                }
          }
        >
          {NOTICES[notice].text}
        </p>
      )}

      <form action={action} className="space-y-4">
        <InputField
          label="Email"
          name="email"
          type="email"
          placeholder="maria@empresa.com"
          icon={Envelope}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <div className="space-y-1">
          <PasswordField
            label="Contraseña"
            name="password"
            placeholder="········"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="flex justify-end">
            <Link
              href="/forgot-password"
              className="inline-flex min-h-11 items-center text-xs font-medium hover:underline"
              style={{ color: 'var(--color-flame-text)' }}
            >
              ¿Olvidaste tu contraseña?
            </Link>
          </div>
        </div>

        {state?.error && (
          <p className="text-sm" style={{ color: 'var(--color-error)' }}>
            {state.error}
          </p>
        )}

        <SubmitButton />
      </form>

      <p
        className="mt-6 text-center text-sm"
        style={{ color: 'var(--color-text-secondary)' }}
      >
        ¿No tienes cuenta?{' '}
        <Link
          href="/register"
          onClick={() => track('sign_up_click', { button_location: 'login' })}
          className="font-medium hover:underline"
          style={{ color: 'var(--color-flame-text)' }}
        >
          Regístrate
        </Link>
      </p>
    </FormCard>
  )
}
