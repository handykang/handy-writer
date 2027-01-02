import { type ComponentType, lazy, Suspense, useEffect, useState } from "react";
import { toast } from "sonner";

import { t } from "@/shared/i18n/locale-store";

/** 앱을 켜고 이만큼 지나면 나머지 화면을 미리 읽어 둔다. 첫 글을 띄우는 일과 겹치지 않을 만큼 늦다. */
const PRELOAD_DELAY_MS = 2000;

/** 앱 파일이 실행 중에 바뀌어 화면을 읽지 못했을 때. 편집하던 글은 그대로 두고 알리기만 한다. */
function LoadFailed() {
  useEffect(() => void toast.error(t("이 화면을 열지 못했어요. 앱을 다시 시작해 주세요.")), []);
  return null;
}

/**
 * 앱을 켤 때는 읽지 않는 화면. 켠 뒤 한가할 때 미리 읽어 두어서, 열면 처음부터 함께 있던 화면처럼 바로 뜬다.
 * 미리 읽기 전에 열면 그 자리에서 읽는다.
 */
export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>) {
  let Loaded: ComponentType<P> | null = null;
  const read = async () => (Loaded ??= await load());
  const View = lazy(async (): Promise<{ default: ComponentType<P> }> => ({ default: await read().catch(() => LoadFailed) }));
  setTimeout(() => requestIdleCallback(() => void read().catch(() => {})), PRELOAD_DELAY_MS);

  return function LazyView(props: P) {
    // 한 번 정한 쪽을 바꾸면 화면이 새로 만들어져 입력하던 내용이 사라지므로, 떠 있는 동안은 처음 고른 것을 쓴다.
    const [Ready] = useState(() => Loaded);
    return Ready ? (
      <Ready {...props} />
    ) : (
      <Suspense fallback={null}>
        <View {...props} />
      </Suspense>
    );
  };
}
