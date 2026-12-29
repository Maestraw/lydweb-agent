// What the Android app does itself, because a browser would do it otherwise: the back button and printing.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const inApp = Capacitor.isNativePlatform();
const phone = inApp ? registerPlugin('Phone') : null;

/** Android's back button: closes what is on top, then goes up a page, and leaves the app only from the first page. */
function back() {
  const top = [...document.querySelectorAll('.MuiModal-root')].pop(), button = document.querySelector('[data-back]'), at = location.hash.slice(1);
  if (top) top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  else if (button) button.click();
  else if (at.includes('/')) location.hash = at.split('/')[0];
  else if (at && at !== 'home') location.hash = 'home';
  else phone.leave();
}
phone?.addListener('back', back);

export const printPage = (name) => (phone ? phone.print({ name }) : window.print());
