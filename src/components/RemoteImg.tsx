import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from 'react';
import { isSnapshotPlaceholder, isSnapshotService } from '../../shared/links.mjs';

const RETRY_MS = [3000, 6000, 12000, 24000];
const HIDDEN = { position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' } as const;

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onError' | 'onLoad'> & {
  src: string;
  /** Mostrado enquanto a captura de tela ainda está sendo gerada. */
  fallback?: ReactNode;
  onFail?: () => void;
};

/**
 * Imagem remota. Capturas do mShots chegam primeiro como um aviso "Generating Preview";
 * nesse caso esconde o aviso, mostra o fallback e tenta de novo até a captura ficar pronta.
 */
export function RemoteImg({ src, fallback = null, onFail, alt = '', ...rest }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const shot = isSnapshotService(src);

  useEffect(() => {
    setAttempt(0);
    setPending(false);
    return () => clearTimeout(timer.current);
  }, [src]);

  const real = shot && attempt ? `${src}${src.includes('?') ? '&' : '?'}_r=${attempt}` : src;
  return (
    <>
      {pending && fallback}
      <img
        {...rest}
        src={real}
        alt={alt}
        referrerPolicy="no-referrer"
        draggable={false}
        style={pending ? HIDDEN : rest.style}
        onLoad={(e) => {
          if (!shot || !isSnapshotPlaceholder(e.currentTarget)) return setPending(false);
          if (attempt >= RETRY_MS.length) {
            setPending(false);
            return onFail?.();
          }
          setPending(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setAttempt((a) => a + 1), RETRY_MS[attempt]);
        }}
        onError={() => onFail?.()}
      />
    </>
  );
}
