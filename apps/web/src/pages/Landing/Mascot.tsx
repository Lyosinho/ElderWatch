/** Mascote da ElderWatch (open-bot-avatar): o quadrado do logo, com olhos que seguem o cursor ou o dedo. */
import { useEffect, useRef } from 'react';
import type { AvatarDefinition } from 'open-bot-avatar';
import { mountAvatar } from 'open-bot-avatar/dom';

const ELDERWATCH: AvatarDefinition = {
  version: 1,
  id: 'elderwatch',
  name: 'ElderWatch',
  body: { path: 'M30 12 H70 A18 18 0 0 1 88 30 V70 A18 18 0 0 1 70 88 H30 A18 18 0 0 1 12 70 V30 A18 18 0 0 1 30 12 Z' },
  eyes: { x: 50, y: 47, spacing: 16, scale: 1.1 },
};

export function Mascot({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    // decorativo: o texto ao lado já diz tudo, então fica fora da leitura de tela
    const avatar = mountAvatar(ref.current, { definition: ELDERWATCH, color: '#df6230', mood: 'happy', followPointer: true, label: '' });
    return () => avatar.destroy();
  }, []);
  return <div ref={ref} className={className} aria-hidden="true" />;
}
