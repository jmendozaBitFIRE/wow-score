'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { motion, useInView } from 'framer-motion'
import { Envelope, Phone, PaperPlaneRight } from '@phosphor-icons/react'
import { useToast } from '@/components/ui/toast'
import { track } from '@/lib/analytics'
import { CONTACT_LIMITS, validateContact, type ContactErrors, type ContactField } from '@/lib/contact-form'
import {
  CONTACT_EMAIL,
  CONTACT_PHONE,
  CONTACT_PHONE_LABEL,
  INSTAGRAM_URL,
  LINKEDIN_URL,
} from '@/lib/site'

const LinkedinIcon = ({ size = 18 }: { size?: number }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
        <rect width="4" height="12" x="2" y="9" />
        <circle cx="4" cy="4" r="2" />
    </svg>
);

const InstagramIcon = ({ size = 18 }: { size?: number }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
);

// ── ANIMATION VARIANTS ────────────────────────────────────────────────────────
const headerContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.12, delayChildren: 0.1 },
  },
}

const headerItemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: 'spring' as const, stiffness: 90, damping: 14 },
  },
}

const cardVariants = {
  hidden: { opacity: 0, y: 30 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: 'spring' as const, stiffness: 80, damping: 15 },
  },
}

// ── SUBCOMPONENTS ────────────────────────────────────────────────────────────

function SectionBadge() {
  return (
    <motion.div
     id="contacto"
      variants={headerItemVariants}
      className="inline-flex items-center gap-2.5 bg-flame/10 border border-flame/25 rounded-full px-4 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-flame mb-5 select-none"
    >
      <div className="relative flex h-1.5 w-1.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-flame opacity-75" />
        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-flame" />
      </div>
      ¿Hablamos?
    </motion.div>
  )
}

function SectionHeader({ isInView }: { isInView: boolean }) {
  return (
    <motion.div
      variants={headerContainerVariants}
      initial="hidden"
      animate={isInView ? 'visible' : 'hidden'}
      className="text-center mb-14 md:mb-16"
    >
      <SectionBadge />

      <motion.h2
  variants={headerItemVariants}
  className="font-heading font-bold text-[clamp(32px,4.5vw,48px)] leading-[1.05] tracking-[-2px] text-paper mb-5"
>
  Estamos listos para <br />
  <span className="text-flame relative inline-block">
    ayudarte
    <svg
      className="absolute -bottom-2 left-0 w-full"
      viewBox="0 0 300 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M2 9C50 3 150 3 298 9"
        stroke="var(--color-flame)"
        strokeWidth="3"
        strokeLinecap="round"
        className="opacity-60"
      />
    </svg>
  </span>
</motion.h2>

      <motion.p
        variants={headerItemVariants}
        className="text-base text-paper max-w-[500px] mx-auto leading-relaxed"
      >
        Escríbenos y nuestro equipo se pondrá en contacto contigo lo antes posible para resolver tus dudas.
      </motion.p>
    </motion.div>
  )
}

const FIELD_ORDER: ContactField[] = ['name', 'email', 'phone', 'message', 'privacy']

function FieldError({ field, errors }: { field: ContactField; errors: ContactErrors }) {
  if (!errors[field]) return null
  return (
    <p id={`${field}-error`} className="text-sm text-red-300">
      {errors[field]}
    </p>
  )
}

export function ContactoSection() {
  const toast = useToast()
  const sectionRef = useRef<HTMLElement>(null)
  const isInView = useInView(sectionRef, { once: true, margin: '-80px' })
  const [agreed, setAgreed] = useState(false)

  const [sending, setSending] = useState(false)
  const [errors, setErrors] = useState<ContactErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const startedAt = useRef(0)

  useEffect(() => {
    startedAt.current = Date.now()
  }, [])

  const showErrors = (form: HTMLFormElement, next: ContactErrors) => {
    setErrors(next)
    const first = FIELD_ORDER.find((f) => next[f])
    const el = first && form.querySelector<HTMLElement>(`#${first}`)
    if (!el) return
    el.focus({ preventScroll: true })
    // Al centro, para que el menú fijo no tape el campo.
    el.scrollIntoView({ block: 'center' })
  }

  const fieldProps = (field: ContactField) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `${field}-error` : undefined,
  })

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (sending) return
    const form = e.currentTarget
    const values = { ...Object.fromEntries(new FormData(form)), privacy: agreed }

    setFormError(null)
    const check = validateContact(values)
    if (!check.ok) return showErrors(form, check.errors)
    setErrors({})

    setSending(true)
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...values, elapsedMs: Date.now() - startedAt.current }),
      })
      const body: { ok?: boolean; error?: string; errors?: ContactErrors } = await res.json().catch(() => ({}))
      if (res.ok && body.ok) {
        track('generate_lead', { form_name: 'contacto' })
        form.reset()
        setAgreed(false)
        toast.success('Recibimos tu mensaje. Te responderemos por correo.')
        return
      }
      if (body.errors) showErrors(form, body.errors)
      setFormError(body.error ?? `No pudimos enviar tu mensaje. Escríbenos a ${CONTACT_EMAIL}.`)
    } catch {
      setFormError(`No hay conexión con el servidor. Revisa tu internet o escríbenos a ${CONTACT_EMAIL}.`)
    } finally {
      setSending(false)
    }
  }

  return (
    <section
      id="contacto"
      ref={sectionRef}
      className="relative bg-ink text-paper py-20 md:py-28 overflow-hidden"
    >
      {/* Background accents */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[400px] bg-[radial-gradient(ellipse,rgba(246,101,2,0.06)_0%,transparent_70%)] pointer-events-none" />
      <div className="absolute bottom-0 right-0 w-[400px] h-[400px] bg-[radial-gradient(circle,rgba(246,101,2,0.04),transparent_70%)] pointer-events-none" />

      <div className="max-w-6xl mx-auto px-6 md:px-12 relative z-10">
        <SectionHeader isInView={isInView} />

        <motion.div
          initial="hidden"
          animate={isInView ? 'visible' : 'hidden'}
          transition={{ staggerChildren: 0.15, delayChildren: 0.3 }}
          className="grid grid-cols-1 lg:grid-cols-5 gap-8 lg:gap-12"
        >
          {/* Formulario */}
          <motion.div
            variants={cardVariants}
            className="lg:col-span-3 bg-white/[0.02] border border-white/10 rounded-[24px] p-8 md:p-10 transition-colors duration-300 hover:bg-white/[0.04] hover:border-white/20"
          >
            <h3 className="text-2xl font-heading font-bold mb-6">Envíanos un mensaje</h3>
            <form onSubmit={handleSubmit} noValidate className="relative flex flex-col gap-5">
              {/* Trampa para bots: las personas no la ven ni llegan a ella con el teclado. */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="fax_alterno">No llenes este campo</label>
                <input type="text" id="fax_alterno" name="fax_alterno" tabIndex={-1} autoComplete="off" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="flex flex-col gap-2">
                  <label htmlFor="name" className="text-sm font-medium text-white">Nombre y Apellido</label>
                  <input
                    type="text"
                    id="name"
                    name="name"
                    autoComplete="name"
                    maxLength={CONTACT_LIMITS.name}
                    {...fieldProps('name')}
                    required
                    className="bg-ink border border-white/40 focus:border-flame focus-visible:ring-2 focus-visible:ring-flame/50 text-white text-sm rounded-xl px-4 py-3 outline-none transition-colors w-full"
                    placeholder="Tu nombre y apellido"
                  />
                  <FieldError field="name" errors={errors} />
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="email" className="text-sm font-medium text-paper">Correo electrónico</label>
                  <input
                    type="email"
                    id="email"
                    name="email"
                    autoComplete="email"
                    maxLength={CONTACT_LIMITS.email}
                    {...fieldProps('email')}
                    required
                    className="bg-ink border border-white/40 focus:border-flame focus-visible:ring-2 focus-visible:ring-flame/50 text-white text-sm rounded-xl px-4 py-3 outline-none transition-colors w-full"
                    placeholder="tu@correo.com"
                  />
                  <FieldError field="email" errors={errors} />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="phone" className="text-sm font-medium text-paper">Teléfono</label>
                <input
                  type="tel"
                  id="phone"
                  name="phone"
                  autoComplete="tel"
                  maxLength={CONTACT_LIMITS.phone}
                  {...fieldProps('phone')}
                  required
                  className="bg-ink border border-white/40 focus:border-flame focus-visible:ring-2 focus-visible:ring-flame/50 text-white text-sm rounded-xl px-4 py-3 outline-none transition-colors w-full"
                  placeholder="+52 55 1234 5678"
                />
                <FieldError field="phone" errors={errors} />
              </div>

              <div className="flex flex-col gap-2">
                <label htmlFor="message" className="text-sm font-medium text-paper">Mensaje</label>
                <textarea
                  id="message"
                  name="message"
                  maxLength={CONTACT_LIMITS.message}
                  {...fieldProps('message')}
                  required
                  rows={4}
                  className="bg-ink border border-white/40 focus:border-flame focus-visible:ring-2 focus-visible:ring-flame/50 text-white text-sm rounded-xl px-4 py-3 outline-none transition-colors w-full resize-none"
                  placeholder="¿En qué podemos ayudarte?"
                />
                <FieldError field="message" errors={errors} />
              </div>

              <div className="flex items-start gap-3 mt-2">
                <input
                  type="checkbox"
                  id="privacy"
                  {...fieldProps('privacy')}
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  required
                  className="mt-0.5 w-5 h-5 shrink-0 rounded border-white/20 bg-transparent text-flame focus:ring-flame"
                />
                <label htmlFor="privacy" className="text-sm text-paper leading-relaxed">
                  He leído y acepto la{' '}
                  <Link href="/politica-de-privacidad" className="text-flame hover:underline underline-offset-2">
                    política de privacidad
                  </Link>
                  .
                </label>
              </div>

              <FieldError field="privacy" errors={errors} />

              {formError && (
                <p role="alert" className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={!agreed || sending}
                className="mt-4 w-full bg-flame hover:bg-flame-strong disabled:bg-white/10 disabled:text-white/40 disabled:cursor-not-allowed  text-on-flame font-bold tracking-[0.01em] text-sm px-6 py-4 rounded-xl transition duration-200 shadow-[0_4px_14px_rgba(246,101,2,0.15)] hover:shadow-[0_8px_24px_rgba(246,101,2,0.25)] hover:-translate-y-0.5 flex items-center justify-center gap-2"
              >
                {sending ? 'Enviando…' : 'Enviar mensaje'}
                <PaperPlaneRight size={16} />
              </button>
            </form>
          </motion.div>

          {/* Información de contacto */}
          <motion.div
            variants={cardVariants}
            className="lg:col-span-2 flex flex-col justify-between bg-gradient-to-b from-flame/10 to-transparent border border-flame/20 rounded-[24px] p-8 md:p-10 shadow-[0_0_30px_rgba(246,101,2,0.05)]"
          >
            <div>
              <p className="text-xs font-semibold text-flame tracking-wider uppercase mb-6">
                Información directa
              </p>
              <h3 className="text-3xl font-heading font-bold mb-8 text-white">Contacta con soporte</h3>
              
              <div className="flex flex-col gap-6 mb-12">
                <a href={`mailto:${CONTACT_EMAIL}`} className="flex items-center gap-4 group">
                  <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center group-hover:bg-flame/20 group-hover:border-flame/50 transition-colors">
                    <Envelope size={20} className="text-flame" />
                  </div>
                  <div>
                    <p className="text-xs text-paper mb-1">Correo electrónico</p>
                    <p className="text-sm font-medium text-paper group-hover:text-flame transition-colors">
                      {CONTACT_EMAIL}
                    </p>
                  </div>
                </a>

                <a href={`tel:${CONTACT_PHONE}`} className="flex items-center gap-4 group">
                  <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center group-hover:bg-flame/20 group-hover:border-flame/50 transition-colors">
                    <Phone size={20} className="text-flame" />
                  </div>
                  <div>
                    <p className="text-xs text-paper mb-1">Teléfono</p>
                    <p className="text-sm font-medium text-paper group-hover:text-flame transition-colors">
                      {CONTACT_PHONE_LABEL}
                    </p>
                  </div>
                </a>
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-paper mb-4">Síguenos en redes</p>
              <div className="flex items-center gap-3">
                <a
                  href={INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="w-11 h-11 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-flame hover:border-flame hover:text-ink transition text-white/80"
                >
                  <InstagramIcon size={18} />
                </a>
                <a
                  href={LINKEDIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="LinkedIn"
                  className="w-11 h-11 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-flame hover:border-flame hover:text-ink transition text-white/80"
                >
                  <LinkedinIcon size={18} />
                </a>
              </div>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </section>
  )
}
