import type { Metadata } from 'next';
import '@fontsource-variable/nunito';
import { ChatWindow } from '@/components/chat/ChatWindow';
import type { ProfileLink } from '@/types';

// Server components run inside the Next.js container and can't resolve a
// relative "/api" path (there's no browser origin), so they talk to the
// backend directly over the Docker network. The browser-side API client
// (lib/api.ts) still uses NEXT_PUBLIC_API_URL ("/api") proxied by nginx.
const INTERNAL_API_URL = process.env.BACKEND_INTERNAL_URL || 'http://backend:4000/api';

async function getData<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${INTERNAL_API_URL}${path}`, { cache: 'no-store' });
    return (await res.json())?.data ?? null;
  } catch {
    return null;
  }
}

const getName = async () => (await getData<{ name?: string }>('/profile'))?.name ?? '';

export async function generateMetadata(): Promise<Metadata> {
  const name = await getName();
  return name
    ? { title: `Ask about ${name}`, description: `Chat with ${name}'s AI agent about his work, projects and skills.` }
    : {};
}

// Runs before the first paint, so a dark-theme visitor never sees a white flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem('personalAiAgent.theme')}catch(e){}
document.documentElement.dataset.chatTheme=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')`;

export default async function HomePage() {
  const [name, socialLinks] = await Promise.all([getName(), getData<{ platform: string; url: string }[]>('/social-links')]);
  const links: ProfileLink[] = (socialLinks ?? [])
    .filter((l) => ['portfolio', 'resume', 'github', 'linkedin'].includes(l.platform.toLowerCase()))
    .map((l) => ({ label: l.platform, url: l.url }));

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      <ChatWindow agentName={name} links={links} />
    </>
  );
}
