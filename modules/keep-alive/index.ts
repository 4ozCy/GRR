// Android foreground service that keeps the app process alive while a delete run is in progress.
// Missing on web, iOS and in tests, where every call is a no-op.
import { requireOptionalNativeModule } from 'expo';

type KeepAliveNative = {
  start(title: string, text: string, progress: number, max: number): void;
  update(title: string, text: string, progress: number, max: number): void;
  stop(): void;
  isUnrestricted(): boolean;
};

const native = requireOptionalNativeModule<KeepAliveNative>('KeepAlive');

export const startKeepAlive = (title: string, text: string, progress: number, max: number) => native?.start(title, text, progress, max);
export const updateKeepAlive = (title: string, text: string, progress: number, max: number) => native?.update(title, text, progress, max);
export const stopKeepAlive = () => native?.stop();

/** False when Android may freeze the app in the background. Always true where there's no service. */
export const isUnrestricted = () => native?.isUnrestricted() ?? true;
