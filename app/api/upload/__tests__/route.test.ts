import { describe, it, expect, beforeEach, vi } from 'vitest'
import { POST } from '../route'

const state = vi.hoisted(() => ({
  rateLimitAllowed: true,
  uploaded: [] as { path: string; contentType: string }[],
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () =>
    Promise.resolve({ auth: { getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }) } }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: () =>
            Promise.resolve({
              data: table === 'profiles'
                ? { company_id: 'company-1' }
                : { id: 'company-1', subscription_status: 'active' },
              error: null,
            }),
        }),
      }),
    }),
    rpc: () => Promise.resolve({ data: state.rateLimitAllowed, error: null }),
    storage: {
      from: () => ({
        upload: (path: string, _body: unknown, opts: { contentType: string }) => {
          state.uploaded.push({ path, contentType: opts.contentType })
          return Promise.resolve({ error: null })
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/ad-images/${path}` } }),
      }),
    },
  }),
}))

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]

function upload(name: string, type: string, bytes: number[] | string) {
  const body = typeof bytes === 'string' ? bytes : new Uint8Array(bytes)
  const fd = new FormData()
  fd.set('file', new File([body], name, { type }))
  return POST(new Request('http://localhost/api/upload', { method: 'POST', body: fd }))
}

beforeEach(() => {
  state.rateLimitAllowed = true
  state.uploaded = []
})

describe('POST /api/upload (M5)', () => {
  it('sube un PNG real a la carpeta de la empresa y del usuario', async () => {
    const res = await upload('mi anuncio..png', 'image/png', PNG)
    expect(res.status).toBe(200)
    expect(state.uploaded).toHaveLength(1)
    expect(state.uploaded[0].path).toMatch(/^company-1\/user-1\/\d+-mi_anuncio\.png$/)
  })

  it('rechaza un archivo que dice ser PNG pero es HTML', async () => {
    const res = await upload('a.png', 'image/png', '<html><script>alert(1)</script></html>')
    expect(res.status).toBe(400)
    expect(state.uploaded).toHaveLength(0)
  })

  it('rechaza si la extensión no coincide con el tipo', async () => {
    const res = await upload('guion.pdf', 'image/png', PNG)
    expect(res.status).toBe(400)
    expect(state.uploaded).toHaveLength(0)
  })

  it('rechaza tipos no permitidos', async () => {
    const res = await upload('a.html', 'text/html', '<html></html>')
    expect(res.status).toBe(400)
  })

  it('responde 429 si se pasa del límite', async () => {
    state.rateLimitAllowed = false
    const res = await upload('a.png', 'image/png', PNG)
    expect(res.status).toBe(429)
    expect(state.uploaded).toHaveLength(0)
  })
})
