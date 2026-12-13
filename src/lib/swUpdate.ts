/**
 * 新しい版が来たら、古い画面のまま残らないようにする。
 *
 * ホーム画面アプリ（PWA）は開き直しても古い画面を出し続けることがある。
 * ここで「更新があるか確認」と「新しい版に切り替わったら画面を読み直す」を入れる。
 * データ（localStorage）には触らない。
 */
export function setupServiceWorkerUpdate(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  const checkForUpdate = () => {
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {
        // 更新確認に失敗しても、アプリ自体はそのまま使える
      });
  };

  window.addEventListener('load', checkForUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  window.addEventListener('focus', checkForUpdate);
}
