import type { Metadata } from 'next';
import { FocusScreen } from '@/features/focus/focus-screen';

export const metadata: Metadata = { title: 'Foco' };

// Server Component shell: the interactive screen is the only client boundary.
export default function Page() {
  return <FocusScreen />;
}
