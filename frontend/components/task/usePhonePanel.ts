'use client';

import { useEffect, type RefObject } from 'react';
import { PHONE, useMedia } from './useMedia';

/** Takes everything that is not on the way down to the element out of reach. Returns the way to undo it. */
function hideEverythingAround(el: HTMLElement, keep: string) {
  const hidden: HTMLElement[] = [];
  for (let node: HTMLElement = el; node.parentElement && node !== document.body; node = node.parentElement) {
    for (const other of node.parentElement.children) {
      if (other === node || !(other instanceof HTMLElement) || other.inert) continue;
      if (other.tagName === 'DIALOG' || other.tagName === 'SCRIPT' || other.getAttribute('aria-label') === keep) continue;
      other.inert = true;
      hidden.push(other);
    }
  }
  return () => hidden.forEach((other) => (other.inert = false));
}

/**
 * On a phone the panel is the whole screen. It follows the visible part of it, so that the comment field stays above
 * the keyboard, and what it covers is out of reach of the keyboard and of screen readers. Messages stay usable.
 */
export function usePhonePanel(panel: RefObject<HTMLElement | null>, messagesLabel: string) {
  const phone = useMedia(PHONE);

  useEffect(() => {
    const el = panel.current;
    const view = window.visualViewport;
    if (!phone || !el || !view) return;
    const follow = () => {
      el.style.setProperty('--view-top', `${view.offsetTop}px`);
      el.style.setProperty('--view-height', `${view.height}px`);
      // What is being typed in stays in sight when the keyboard takes half of the screen.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && el.contains(focused) && focused.matches('input, textarea')) focused.scrollIntoView({ block: 'nearest' });
    };
    follow();
    view.addEventListener('resize', follow);
    view.addEventListener('scroll', follow);
    return () => {
      view.removeEventListener('resize', follow);
      view.removeEventListener('scroll', follow);
      el.style.removeProperty('--view-top');
      el.style.removeProperty('--view-height');
    };
  }, [phone, panel]);

  useEffect(() => {
    const el = panel.current;
    if (!phone || !el) return;
    return hideEverythingAround(el, messagesLabel);
  }, [phone, panel, messagesLabel]);

  return phone;
}
