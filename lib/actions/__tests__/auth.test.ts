import { describe, it, expect, beforeEach, vi } from 'vitest'

// ─────────────────────────────────────────────────────────────
// Mutable state — hoisted so it's available inside vi.mock()
// factories before any imports are resolved.
// ─────────────────────────────────────────────────────────────
const state = vi.hoisted(() => ({
  signUpResult: { data: { user: { id: 'user-1', identities: [{}] } }, error: null } as {
    data: { user: { id: string; identities: unknown[] } | null }
    error: { message: string } | null
  },
  existingCompany: null as { id: string } | null,
  companyInsertResult: { data: { id: 'company-1' }, error: null } as {
    data: { id: string } | null
    error: { message: string; code?: string } | null
  },
  profileInsertResult: { error: null } as { error: { message: string } | null },
  insertedCompany: null as Record<string, unknown> | null,
  insertedProfile: null as Record<string, unknown> | null,
  deletedUserIds: [] as string[],
  deletedCompanyIds: [] as string[],
  redirectedTo: null as string | null,
  signUpArgs: null as Record<string, unknown> | null,
  resetArgs: null as { email: string; options: { redirectTo: string } } | null,
  requestOrigin: 'https://evil.example',
  cookies: {} as Record<string, string>,
}))

// Una petición con cabecera Origin falsa: los enlaces de correo no deben usarla.
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ origin: state.requestOrigin, host: 'evil.example' })),
  cookies: () => Promise.resolve({ set: (name: string, value: string) => { state.cookies[name] = value } }),
}))

// registerAction() hace redirect() al final del camino feliz — fuera de un
// request real de Next.js esto no funciona solo, así que se mockea y se usa
// un throw como señal (igual a como Next.js lo implementa internamente).
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    state.redirectedTo = url
    throw new Error('NEXT_REDIRECT')
  },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () =>
    Promise.resolve({
      auth: {
        signUp: (args: Record<string, unknown>) => {
          state.signUpArgs = args
          return Promise.resolve(state.signUpResult)
        },
        resetPasswordForEmail: (email: string, options: { redirectTo: string }) => {
          state.resetArgs = { email, options }
          return Promise.resolve({ error: null })
        },
      },
    }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'companies') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: state.existingCompany, error: null }),
            }),
          }),
          insert: (data: Record<string, unknown>) => {
            state.insertedCompany = data
            return { select: () => ({ single: () => Promise.resolve(state.companyInsertResult) }) }
          },
          delete: () => ({
            eq: (_col: string, id: string) => {
              state.deletedCompanyIds.push(id)
              return Promise.resolve({ error: null })
            },
          }),
        }
      }
      if (table === 'profiles') {
        return {
          insert: (data: Record<string, unknown>) => {
            state.insertedProfile = data
            return Promise.resolve(state.profileInsertResult)
          },
        }
      }
      return {}
    },
    auth: {
      admin: {
        deleteUser: (id: string) => {
          state.deletedUserIds.push(id)
          return Promise.resolve({ error: null })
        },
      },
    },
  }),
}))

const { registerAction, forgotPasswordAction } = await import('../auth')

function formData(fields: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  return fd
}

const VALID_FIELDS = {
  full_name: 'Jose Mendoza',
  company_name: 'Wow Agency',
  email: 'jose@wowagency.com',
  password: 'secret123',
}

beforeEach(() => {
  state.signUpResult = { data: { user: { id: 'user-1', identities: [{}] } }, error: null }
  state.existingCompany = null
  state.companyInsertResult = { data: { id: 'company-1' }, error: null }
  state.profileInsertResult = { error: null }
  state.insertedCompany = null
  state.insertedProfile = null
  state.deletedUserIds = []
  state.deletedCompanyIds = []
  state.redirectedTo = null
})

describe('registerAction', () => {
  it('bloquea el registro si ya existe una compañía con ese slug, sin tocar Auth', async () => {
    state.existingCompany = { id: 'company-existing' }

    const result = await registerAction(undefined, formData(VALID_FIELDS))

    expect(result?.error).toMatch(/ya existe una compañía/i)
    expect(state.insertedCompany).toBeNull()
    expect(state.insertedProfile).toBeNull()
    expect(state.deletedUserIds).toEqual([])
  })

  it('registra exitosamente cuando el nombre de compañía está libre', async () => {
    await expect(registerAction(undefined, formData(VALID_FIELDS))).rejects.toThrow('NEXT_REDIRECT')

    expect(state.redirectedTo).toBe('/login?registered=true')
    expect(state.insertedCompany).toMatchObject({ name: 'Wow Agency', slug: 'wow-agency' })
    expect(state.insertedProfile).toMatchObject({ id: 'user-1', company_id: 'company-1', role: 'owner' })
    expect(state.deletedUserIds).toEqual([])
  })

  it('condición de carrera en el insert de company (23505): borra el auth.user huérfano en vez de dejarlo atascado', async () => {
    state.companyInsertResult = {
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint "companies_slug_key"' },
    }

    const result = await registerAction(undefined, formData(VALID_FIELDS))

    expect(result?.error).toMatch(/ya existe una compañía/i)
    expect(state.deletedUserIds).toEqual(['user-1'])
    expect(state.insertedProfile).toBeNull()
  })

  it('si el insert de profile falla, borra tanto el auth.user como la company recién creada', async () => {
    state.profileInsertResult = { error: { message: 'boom' } }

    const result = await registerAction(undefined, formData(VALID_FIELDS))

    // El mensaje interno de la base no llega al usuario (B2)
    expect(result?.error).toBe('No se pudo completar el registro. Intenta de nuevo.')
    expect(result?.error).not.toContain('boom')
    expect(state.deletedUserIds).toEqual(['user-1'])
    expect(state.deletedCompanyIds).toEqual(['company-1'])
  })

  it('rechaza si falta algún campo', async () => {
    const result = await registerAction(undefined, formData({ ...VALID_FIELDS, full_name: '' }))
    expect(result?.error).toMatch(/requeridos/i)
  })

  it('rechaza contraseñas cortas', async () => {
    const result = await registerAction(undefined, formData({ ...VALID_FIELDS, password: '123' }))
    expect(result?.error).toMatch(/al menos 8 caracteres/i)
  })

  it('rechaza contraseñas de 7 caracteres y acepta 8', async () => {
    const short = await registerAction(undefined, formData({ ...VALID_FIELDS, password: '1234567' }))
    expect(short?.error).toMatch(/al menos 8 caracteres/i)
    await expect(registerAction(undefined, formData({ ...VALID_FIELDS, password: '12345678' }))).rejects.toThrow('NEXT_REDIRECT')
  })

  it('el enlace de confirmación usa NEXT_PUBLIC_APP_URL', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://score.wowagency.com.mx/')
    await expect(registerAction(undefined, formData(VALID_FIELDS))).rejects.toThrow('NEXT_REDIRECT')
    expect(state.signUpArgs).toMatchObject({
      options: { emailRedirectTo: 'https://score.wowagency.com.mx/auth/callback?next=%2Fdashboard%3Fconfirmado%3D1' },
    })
    vi.unstubAllEnvs()
  })
})

describe('evento de Analytics del registro', () => {
  it('deja la cookie sign_up solo cuando la cuenta se creó', async () => {
    state.cookies = {}
    await registerAction(undefined, formData({ ...VALID_FIELDS, password: '123' }))
    expect(state.cookies).toEqual({})
    await expect(registerAction(undefined, formData(VALID_FIELDS))).rejects.toThrow('NEXT_REDIRECT')
    expect(state.cookies).toEqual({ wow_evento: 'sign_up' })
  })
})

describe('forgotPasswordAction', () => {
  it('arma el enlace con NEXT_PUBLIC_APP_URL e ignora la cabecera Origin', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://score.wowagency.com.mx')
    await expect(forgotPasswordAction(undefined, formData({ email: 'a@b.com' }))).rejects.toThrow('NEXT_REDIRECT')
    const redirectTo = (state.resetArgs as { options: { redirectTo: string } } | null)?.options.redirectTo
    expect(redirectTo).toBe('https://score.wowagency.com.mx/auth/callback?next=/reset-password')
    expect(redirectTo).not.toContain('evil.example')
    vi.unstubAllEnvs()
  })
})
