import type { ComponentProps } from 'react'
import { SampleOnboarding } from '../features/onboarding/SampleOnboarding'
import { App } from './App'

export type DemoAppProps = Omit<ComponentProps<typeof App>, 'sampleOnboarding'>

export function DemoApp(props: DemoAppProps) {
  return <App {...props} sampleOnboarding={SampleOnboarding} />
}
