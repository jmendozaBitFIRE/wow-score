import { HeroSection }         from '@/components/landing/HeroSection'
import { ComoFuncionaSection } from '@/components/landing/ComoFuncionaSection'
import { VentajasSection }     from '@/components/landing/VentajasSection'
import { MediosSection }       from '@/components/landing/MediosSection'
import { PreciosSection }      from '@/components/landing/PreciosSection'
import { ContactoSection }       from '@/components/landing/ContactoSection'
import { LandingPageShell } from '@/components/landing/LandingPageShell'
import { TutorialVideoModal, TutorialVideoSection } from '@/components/landing/tutorial/TutorialVideo'

export const metadata = {
  title: '¿Tu publicidad realmente impacta? — WOW Score',
  description:
    'Sube tu pieza publicitaria y obtén un análisis en 10 dimensiones basado en la Fórmula WOW Score. Decisiones más inteligentes. Campañas que conectan.',
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: 'WOW Score', locale: 'es_MX', url: '/' },
}

export default function LandingPage() {
  return (
    <LandingPageShell>
      <HeroSection />
      <ComoFuncionaSection />
      <VentajasSection />
      <MediosSection />
      <TutorialVideoSection />
      <PreciosSection />
      <ContactoSection />
      <TutorialVideoModal autoOpen />
    </LandingPageShell>
  )
}
