import React, { useEffect, useRef } from 'react';

/**
 * Standard CSS 1 cm distance in logical pixels (96 CSS px / 2.54 cm ≈ 37.8 px).
 */
export const ONE_CM_PX = Math.round(96 / 2.54);

/**
 * Returns true if the pointer coordinate is strictly farther than `marginPx`
 * from the active bounding rectangle of `element`.
 */
export function isPointOutsideElementByMargin(
  clientX: number,
  clientY: number,
  element: HTMLElement | null,
  marginPx: number = ONE_CM_PX
): boolean {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  const dx =
    clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
  const dy =
    clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
  return Math.hypot(dx, dy) > marginPx;
}

/**
 * Provides backdrop handlers and a ref for modal content so the modal closes
 * only when the user clicks strictly farther than ~1 cm (38px) from the dialog,
 * or presses Escape. Ignores drags that originate inside the dialog.
 */
export function useBackdropClose(
  isOpen: boolean,
  onClose: () => void,
  marginPx: number = ONE_CM_PX
) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const pointerDownFarOutsideRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const backdropProps = {
    onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
      pointerDownFarOutsideRef.current = isPointOutsideElementByMargin(
        e.clientX,
        e.clientY,
        dialogRef.current,
        marginPx
      );
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (
        pointerDownFarOutsideRef.current &&
        isPointOutsideElementByMargin(e.clientX, e.clientY, dialogRef.current, marginPx)
      ) {
        onClose();
      }
      pointerDownFarOutsideRef.current = false;
    },
  };

  return { dialogRef, backdropProps };
}
